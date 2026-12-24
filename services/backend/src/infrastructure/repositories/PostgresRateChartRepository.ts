import { IRateChartRepository } from '../../application/ports/index.js';
import { MilkCategory } from '../../domain/entities/Customer.js';
import { RateChart, RateChartProps, RateMatrixCell } from '../../domain/entities/RateChart.js';
import { DomainError, DomainValidationError } from '../../domain/errors/index.js';
import { tenantDbManager } from '../database/TenantDatabaseManager.js';
import { formatDateInTimeZone } from '@dfarm/shared-types';
import { getTimeZoneDayBounds, resolveDairyTimezone } from '../../application/services/DairyTimeService.js';
import { isMissingSchemaError } from '../../shared/errors/postgres-error.js';

export class PostgresRateChartRepository implements IRateChartRepository {
  private async getStrictDb(organizationId?: string) {
    const trimmedOrgId = organizationId?.trim() || '';
    if (!trimmedOrgId || tenantDbManager.isPlatformFederationDairy(trimmedOrgId)) {
      throw new DomainValidationError(
        'A concrete dairy organizationId is required for rate chart queries.',
        'INVALID_TENANT_CONTEXT'
      );
    }
    return tenantDbManager.getStrictTenantDb(trimmedOrgId);
  }

  public async getActiveRateChart(
    centerId: string,
    organizationId: string,
    category: MilkCategory,
    businessDate: string
  ): Promise<RateChart> {
    const client = await this.getStrictDb(organizationId);
    const trimmedCenterId = centerId?.trim() || '';
    const hasCenter = trimmedCenterId.length > 0;
    const centerClause = hasCenter ? '(rc.center_id = $3 OR rc.center_id IS NULL)' : 'rc.center_id IS NULL';

    const tz = await resolveDairyTimezone(organizationId, trimmedCenterId || null);
    const cleanBusinessDate = /^\d{4}-\d{2}-\d{2}$/.test(String(businessDate || '').trim())
      ? String(businessDate).trim()
      : formatDateInTimeZone(businessDate || new Date(), tz);
    const { startUtcIso, endUtcIso } = getTimeZoneDayBounds(cleanBusinessDate, tz);

    const endParamIdx = hasCenter ? 4 : 3;
    const startParamIdx = hasCenter ? 5 : 4;

    const buildQuery = (opts: { withStatusColumn: boolean; withExtended059: boolean; withBounds018: boolean }) => `
      SELECT 
        rc.id AS chart_id,
        rc.organization_id,
        rc.center_id,
        rc.name,
        rc.milk_category,
        rc.pricing_type,
        ${opts.withExtended059 ? 'rc.axes_mode AS chart_axes_mode,' : 'NULL::varchar AS chart_axes_mode,'}
        rcv.id AS version_id,
        rcv.version_number,
        ${opts.withExtended059 ? 'rcv.axes_mode AS version_axes_mode,' : 'NULL::varchar AS version_axes_mode,'}
        rcv.base_rate,
        rcv.base_fat,
        rcv.base_snf,
        ${opts.withBounds018 ? 'rcv.fat_min, rcv.fat_max, rcv.snf_min, rcv.snf_max,' : 'NULL::numeric AS fat_min, NULL::numeric AS fat_max, NULL::numeric AS snf_min, NULL::numeric AS snf_max,'}
        ${opts.withExtended059 ? 'rcv.degree_min, rcv.degree_max,' : 'NULL::numeric AS degree_min, NULL::numeric AS degree_max,'}
        rcv.formula_definition,
        rcv.effective_from
      FROM rate_charts rc
      JOIN rate_chart_versions rcv ON rcv.rate_chart_id = rc.id
      WHERE rc.organization_id = $1
        AND rc.milk_category = $2
        AND rc.is_active = TRUE
        AND ${centerClause}
        ${
          opts.withStatusColumn
            ? "AND ((rcv.is_approved = TRUE AND rcv.status IN ('PUBLISHED', 'ACTIVE')) OR (rcv.status IS NULL AND rcv.is_approved = TRUE)) AND (rcv.status IS NULL OR rcv.status NOT IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SUPERSEDED', 'ARCHIVED', 'DEACTIVATED', 'INACTIVE', 'CANCELLED'))"
            : 'AND rcv.is_approved = TRUE'
        }
        AND rcv.effective_from <= $${endParamIdx}::timestamptz
        AND (rcv.effective_to IS NULL OR rcv.effective_to >= $${startParamIdx}::timestamptz)
      ORDER BY (CASE WHEN rc.center_id IS NOT NULL THEN 1 ELSE 2 END) ASC, rcv.version_number DESC
      LIMIT 1;
    `;

    const queryParams = hasCenter
      ? [organizationId.trim(), category, trimmedCenterId, endUtcIso, startUtcIso]
      : [organizationId.trim(), category, endUtcIso, startUtcIso];

    let result;
    try {
      try {
        result = await client.query(buildQuery({ withStatusColumn: true, withExtended059: true, withBounds018: true }), queryParams);
      } catch (err059: any) {
        if (!isMissingSchemaError(err059)) {
          throw err059;
        }
        try {
          result = await client.query(buildQuery({ withStatusColumn: true, withExtended059: false, withBounds018: true }), queryParams);
        } catch (errLegacy: any) {
          if (!isMissingSchemaError(errLegacy)) {
            throw errLegacy;
          }
          result = await client.query(buildQuery({ withStatusColumn: false, withExtended059: false, withBounds018: false }), queryParams);
        }
      }
    } catch (err: any) {
      if (err instanceof DomainError) {
        throw err;
      }
      throw new DomainError(
        `Authoritative rate chart lookup failed: ${err?.message || 'database unavailable'}`,
        'RATE_CHART_DB_UNAVAILABLE',
        503
      );
    }

    if (!result || result.rows.length === 0) {
      throw new DomainError(
        `No approved effective ${category} rate chart is active for date ${businessDate}. Configure and approve a rate chart before collection or rate preview.`,
        'RATE_CHART_UNAVAILABLE',
        404
      );
    }

    const row = result.rows[0];
    let cellsResult;
    try {
      try {
        cellsResult = await client.query(
          `SELECT fat_percentage, snf_percentage, degree_percentage, rate_per_unit 
           FROM rate_chart_cells 
           WHERE rate_chart_version_id = $1`,
          [row.version_id]
        );
      } catch (cellColErr: any) {
        if (!isMissingSchemaError(cellColErr)) {
          throw cellColErr;
        }
        cellsResult = await client.query(
          `SELECT fat_percentage, snf_percentage, NULL::numeric AS degree_percentage, rate_per_unit 
           FROM rate_chart_cells 
           WHERE rate_chart_version_id = $1`,
          [row.version_id]
        );
      }
    } catch (err: any) {
      throw new DomainError(
        `Rate chart matrix cell lookup failed: ${err?.message || 'database unavailable'}`,
        'RATE_CHART_DB_UNAVAILABLE',
        503
      );
    }

    const cells: RateMatrixCell[] = cellsResult.rows.map((c: any) => ({
      fat: Number(c.fat_percentage),
      snf: c.snf_percentage !== null && c.snf_percentage !== undefined ? Number(c.snf_percentage) : null,
      degree: c.degree_percentage !== null && c.degree_percentage !== undefined ? Number(c.degree_percentage) : null,
      ratePerLiter: Number(c.rate_per_unit),
    }));

    const formula = row.formula_definition || {};
    const parsedBaseRate =
      row.base_rate !== null && row.base_rate !== undefined && Number.isFinite(Number(row.base_rate))
        ? Number(row.base_rate)
        : NaN;
    const parsedBaseFat =
      row.base_fat !== null && row.base_fat !== undefined && Number.isFinite(Number(row.base_fat))
        ? Number(row.base_fat)
        : undefined;
    const parsedBaseSnf =
      row.base_snf !== null && row.base_snf !== undefined && Number.isFinite(Number(row.base_snf))
        ? Number(row.base_snf)
        : undefined;
    const parsedBaseDegree =
      formula.baseDegree !== null && formula.baseDegree !== undefined && Number.isFinite(Number(formula.baseDegree))
        ? Number(formula.baseDegree)
        : undefined;
    const parsedFatFactor =
      formula.fatFactor !== null && formula.fatFactor !== undefined && Number.isFinite(Number(formula.fatFactor))
        ? Number(formula.fatFactor)
        : undefined;
    const parsedSnfFactor =
      formula.snfFactor !== null && formula.snfFactor !== undefined && Number.isFinite(Number(formula.snfFactor))
        ? Number(formula.snfFactor)
        : undefined;
    const parsedDegreeFactor =
      formula.degreeFactor !== null && formula.degreeFactor !== undefined && Number.isFinite(Number(formula.degreeFactor))
        ? Number(formula.degreeFactor)
        : undefined;

    if (cells.length === 0 && (!Number.isFinite(parsedBaseRate) || parsedBaseRate <= 0)) {
      throw new DomainError(
        `Active ${category} rate chart version v${row.version_number} lacks both rate cells and valid base rate configuration.`,
        'RATE_CHART_UNAVAILABLE',
        404
      );
    }

    const validPricingTypes = new Set<RateChartProps['pricingType']>([
      'GRID',
      'TWO_AXIS_FORMULA',
      'TOTAL_SOLIDS_FORMULA',
      'FORMULA',
    ]);
    const formulaPricingType = formula.pricingType as RateChartProps['pricingType'] | undefined;
    const pricingType: RateChartProps['pricingType'] =
      formulaPricingType && validPricingTypes.has(formulaPricingType)
        ? formulaPricingType
        : validPricingTypes.has(row.pricing_type)
          ? row.pricing_type
          : 'FORMULA';

    const axesMode =
      row.version_axes_mode ||
      row.chart_axes_mode ||
      (formula.axesMode as RateChartProps['axesMode']) ||
      undefined;

    const props: RateChartProps = {
      id: row.chart_id,
      organizationId: row.organization_id,
      centerId: row.center_id,
      name: row.name,
      milkCategory: row.milk_category,
      pricingType,
      axesMode,
      version: row.version_number,
      versionId: row.version_id,
      baseRatePerLiter: Number.isFinite(parsedBaseRate) ? parsedBaseRate : 0,
      baseFat: parsedBaseFat,
      baseSnf: parsedBaseSnf,
      baseDegree: parsedBaseDegree,
      fatFactor: parsedFatFactor,
      snfFactor: parsedSnfFactor,
      degreeFactor: parsedDegreeFactor,
      fatMin: row.fat_min !== null && row.fat_min !== undefined ? Number(row.fat_min) : null,
      fatMax: row.fat_max !== null && row.fat_max !== undefined ? Number(row.fat_max) : null,
      snfMin: row.snf_min !== null && row.snf_min !== undefined ? Number(row.snf_min) : null,
      snfMax: row.snf_max !== null && row.snf_max !== undefined ? Number(row.snf_max) : null,
      degreeMin: row.degree_min !== null && row.degree_min !== undefined ? Number(row.degree_min) : null,
      degreeMax: row.degree_max !== null && row.degree_max !== undefined ? Number(row.degree_max) : null,
      cells,
      isActive: true,
      effectiveFrom: row.effective_from?.toISOString?.() || String(row.effective_from),
    };

    return new RateChart(props);
  }
}
