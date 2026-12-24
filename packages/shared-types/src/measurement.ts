// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// DAIRY-WISE MEASUREMENT & RATE MATCHING CONFIGURATION CONTRACT
// ==============================================================================

import { MilkCategory } from './enums.js';

export type PricingAxesMode = 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE';
export type DegreeFieldMeaning = 'CLR_LACTOMETER_DEGREE';
export type MeasurementConfigSource =
  | 'ACTIVE_TENANT_CONFIG'
  | 'ACTIVE_CONTROL_PLANE_CONFIG'
  | 'PLATFORM_DEFAULT'
  | 'SCHEMA_NOT_READY'
  | 'DATABASE_UNAVAILABLE';

export interface DairyMeasurementConfigDTO {
  id?: string;
  organizationId: string;
  centerId?: string | null;
  versionNumber: number;
  isActive: boolean;
  source?: MeasurementConfigSource;
  isSavedConfig?: boolean;

  fatEnabled: boolean;
  fatRequired: boolean;
  fatUsedForRate: boolean;

  snfEnabled: boolean;
  snfRequired: boolean;
  snfUsedForRate: boolean;

  /**
   * Degree = Corrected Lactometer Reading (CLR) in Lactometer Degrees (standard IS 10083, 18.0-38.0 / 15.0-45.0).
   * Matches MilkAnalyzerDriver frame field CLR=... and milk_collections.clr_density.
   */
  degreeEnabled: boolean;
  degreeRequired: boolean;
  degreeUsedForRate: boolean;
  degreeFieldMeaning: DegreeFieldMeaning;
  degreeUnit: 'CLR';

  pricingAxesMode: PricingAxesMode;

  /**
   * Configurable shift boundaries in dairy timezone (24h integer hour).
   * Standard dairy schedule:
   * - Morning: [5, 12) => 05:00..11:59:59 (closes at 12:00)
   * - Evening: [16, 23) => 16:00..22:59:59 (closes at 23:00)
   * Outside these windows (12:00..15:59 and 23:00..04:59) collection is closed.
   */
  morningShiftStartHour: number;
  morningShiftEndHour: number;
  eveningShiftStartHour?: number;
  eveningShiftEndHour?: number;

  fatMin?: number | null;
  fatMax?: number | null;
  snfMin?: number | null;
  snfMax?: number | null;
  degreeMin?: number | null;
  degreeMax?: number | null;

  updatedAt?: string;
}

export const DEFAULT_DAIRY_MEASUREMENT_CONFIG: Omit<DairyMeasurementConfigDTO, 'organizationId'> = {
  versionNumber: 1,
  isActive: true,
  fatEnabled: true,
  fatRequired: true,
  fatUsedForRate: true,
  snfEnabled: true,
  snfRequired: true,
  snfUsedForRate: true,
  degreeEnabled: false,
  degreeRequired: false,
  degreeUsedForRate: false,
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
  degreeMin: 15.0,
  degreeMax: 45.0,
};

export function derivePricingAxesMode(config: Pick<
  DairyMeasurementConfigDTO,
  'fatUsedForRate' | 'snfUsedForRate' | 'degreeUsedForRate' | 'snfEnabled' | 'degreeEnabled'
>): PricingAxesMode {
  if (config.degreeEnabled && config.degreeUsedForRate && config.snfEnabled && config.snfUsedForRate) {
    return 'FAT_SNF_DEGREE';
  }
  if (config.snfEnabled && config.snfUsedForRate) {
    return 'FAT_SNF';
  }
  return 'FAT_ONLY';
}

export interface ChartAxesCompatibilityResult {
  isCompatible: boolean;
  requiredField?: 'FAT' | 'SNF' | 'DEGREE';
  reason?: string;
}

/**
 * Category-aware compatibility check between a milk category's active rate chart axes
 * and the global measurement capture configuration.
 *
 * Allows COW (`FAT_SNF_DEGREE`) and BUFFALO (`FAT_SNF`) charts to coexist whenever
 * the global capture config enables Fat, SNF, and Degree — while failing closed if
 * an active chart requires a measurement that is disabled.
 */
export function validateChartAxesAgainstMeasurementConfig(
  chartAxesMode: PricingAxesMode,
  config: Pick<DairyMeasurementConfigDTO, 'fatEnabled' | 'snfEnabled' | 'degreeEnabled'>
): ChartAxesCompatibilityResult {
  if (config.fatEnabled === false) {
    return {
      isCompatible: false,
      requiredField: 'FAT',
      reason: `Rate chart '${chartAxesMode}' requires Fat %, which is disabled in measurement configuration.`,
    };
  }
  if ((chartAxesMode === 'FAT_SNF' || chartAxesMode === 'FAT_SNF_DEGREE') && !config.snfEnabled) {
    return {
      isCompatible: false,
      requiredField: 'SNF',
      reason: `Rate chart '${chartAxesMode}' requires SNF %, which is disabled in measurement configuration.`,
    };
  }
  if (chartAxesMode === 'FAT_SNF_DEGREE' && !config.degreeEnabled) {
    return {
      isCompatible: false,
      requiredField: 'DEGREE',
      reason: `Rate chart 'FAT_SNF_DEGREE' requires Degree (CLR), which is disabled in measurement configuration.`,
    };
  }
  return { isCompatible: true };
}

export function validateMeasurementConfigDefinition(cfg: Partial<DairyMeasurementConfigDTO>): string[] {
  const errors: string[] = [];
  if (cfg.fatEnabled === false) {
    errors.push('Fat measurement must remain enabled for milk collection.');
  }
  if (cfg.fatRequired === false) {
    errors.push('Fat measurement must remain required for milk collection.');
  }
  if (cfg.fatUsedForRate === false) {
    errors.push('Fat measurement must remain used for rate calculation.');
  }
  if (cfg.fatRequired && !cfg.fatEnabled) {
    errors.push('fatRequired cannot be true when fatEnabled is false.');
  }
  if (cfg.fatUsedForRate && !cfg.fatEnabled) {
    errors.push('fatUsedForRate cannot be true when fatEnabled is false.');
  }
  if (cfg.snfRequired && !cfg.snfEnabled) {
    errors.push('snfRequired cannot be true when snfEnabled is false.');
  }
  if (cfg.snfUsedForRate && !cfg.snfEnabled) {
    errors.push('snfUsedForRate cannot be true when snfEnabled is false.');
  }
  if (cfg.degreeRequired && !cfg.degreeEnabled) {
    errors.push('degreeRequired cannot be true when degreeEnabled is false.');
  }
  if (cfg.degreeUsedForRate && !cfg.degreeEnabled) {
    errors.push('degreeUsedForRate cannot be true when degreeEnabled is false.');
  }
  if (cfg.degreeUsedForRate && !cfg.snfUsedForRate) {
    errors.push('Fat + SNF + Degree rate matching requires SNF to also be enabled and used for rate.');
  }
  if (cfg.morningShiftStartHour !== undefined && cfg.morningShiftEndHour !== undefined) {
    if (
      !Number.isInteger(cfg.morningShiftStartHour) ||
      cfg.morningShiftStartHour < 0 ||
      cfg.morningShiftStartHour > 23
    ) {
      errors.push('morningShiftStartHour must be an integer between 0 and 23.');
    }
    if (
      !Number.isInteger(cfg.morningShiftEndHour) ||
      cfg.morningShiftEndHour < 1 ||
      cfg.morningShiftEndHour > 24
    ) {
      errors.push('morningShiftEndHour must be an integer between 1 and 24.');
    }
    if (cfg.morningShiftStartHour === cfg.morningShiftEndHour) {
      errors.push('morningShiftStartHour and morningShiftEndHour cannot be equal.');
    }
  }
  if (cfg.eveningShiftStartHour !== undefined && cfg.eveningShiftEndHour !== undefined) {
    if (
      !Number.isInteger(cfg.eveningShiftStartHour) ||
      cfg.eveningShiftStartHour < 0 ||
      cfg.eveningShiftStartHour > 23
    ) {
      errors.push('eveningShiftStartHour must be an integer between 0 and 23.');
    }
    if (
      !Number.isInteger(cfg.eveningShiftEndHour) ||
      cfg.eveningShiftEndHour < 1 ||
      cfg.eveningShiftEndHour > 24
    ) {
      errors.push('eveningShiftEndHour must be an integer between 1 and 24.');
    }
    if (cfg.eveningShiftStartHour === cfg.eveningShiftEndHour) {
      errors.push('eveningShiftStartHour and eveningShiftEndHour cannot be equal.');
    }
  }
  return errors;
}

export interface MeasurementValidationOutput {
  isValid: boolean;
  errorCode?: string;
  errors: string[];
  normalized: {
    weightLiters: number;
    fatPercentage: number | null;
    snfPercentage: number | null;
    degreeValue: number | null;
  };
}

/**
 * Validates incoming collection measurements strictly against the dairy's measurement configuration.
 * Never treats numeric 0 as a valid missing optional value.
 */
export function validateMeasurementInputsAgainstConfig(params: {
  config: Pick<
    DairyMeasurementConfigDTO,
    | 'fatEnabled'
    | 'fatRequired'
    | 'fatUsedForRate'
    | 'snfEnabled'
    | 'snfRequired'
    | 'snfUsedForRate'
    | 'degreeEnabled'
    | 'degreeRequired'
    | 'degreeUsedForRate'
    | 'fatMin'
    | 'fatMax'
    | 'snfMin'
    | 'snfMax'
    | 'degreeMin'
    | 'degreeMax'
  >;
  milkCategory: MilkCategory | 'COW' | 'BUFFALO';
  weightLiters: number;
  fatPercentage?: number | null;
  snfPercentage?: number | null;
  degreeValue?: number | null;
  /**
   * Optional active rate chart axes for the selected milk category.
   * When provided, required pricing axes follow the category's approved chart
   * (e.g. COW=FAT_SNF_DEGREE while BUFFALO=FAT_SNF) instead of forcing global degreeUsedForRate.
   */
  chartAxesMode?: PricingAxesMode;
}): MeasurementValidationOutput {
  const { config, milkCategory, chartAxesMode } = params;
  const errors: string[] = [];
  let errorCode: string | undefined;

  const weight = Number(params.weightLiters);
  if (!Number.isFinite(weight) || weight <= 0 || weight > 500) {
    return {
      isValid: false,
      errorCode: 'INVALID_WEIGHT',
      errors: [`Milk weight/quantity must be between 0.01 and 500. Received: ${params.weightLiters}`],
      normalized: { weightLiters: 0, fatPercentage: null, snfPercentage: null, degreeValue: null },
    };
  }

  const normalizeOptional = (raw: number | null | undefined, label: string, enabled: boolean): number | null => {
    if (raw === undefined || raw === null || (raw as unknown) === '') {
      return null;
    }
    const num = Number(raw);
    if (!Number.isFinite(num)) {
      errorCode = errorCode || 'INVALID_MEASUREMENT_VALUE';
      errors.push(`${label} must be a finite number.`);
      return null;
    }
    if (num <= 0) {
      errorCode = errorCode || (enabled ? 'ZERO_MEASUREMENT_NOT_ALLOWED' : 'DISALLOWED_MEASUREMENT_FIELD');
      errors.push(`${label} cannot be zero or negative; omit or send null when not measured.`);
      return null;
    }
    return num;
  };

  const fatRaw = normalizeOptional(params.fatPercentage, 'Fat %', config.fatEnabled);
  const snfRaw = normalizeOptional(params.snfPercentage, 'SNF %', config.snfEnabled);
  const degRaw = normalizeOptional(params.degreeValue, 'Degree (CLR)', config.degreeEnabled);

  // Allowed field enforcement
  if (!config.fatEnabled && fatRaw !== null) {
    errorCode = errorCode || 'DISALLOWED_MEASUREMENT_FIELD';
    errors.push('Fat measurement is disabled in this dairy configuration.');
  }
  if (!config.snfEnabled && snfRaw !== null) {
    errorCode = errorCode || 'DISALLOWED_MEASUREMENT_FIELD';
    errors.push('SNF measurement is disabled in this dairy configuration (Fat-only dairy).');
  }
  if (!config.degreeEnabled && degRaw !== null) {
    errorCode = errorCode || 'DISALLOWED_MEASUREMENT_FIELD';
    errors.push('Degree (CLR) measurement is disabled in this dairy configuration.');
  }

  // Required / used-for-rate field enforcement
  const snfNeededForRate = chartAxesMode
    ? chartAxesMode === 'FAT_SNF' || chartAxesMode === 'FAT_SNF_DEGREE'
    : config.snfUsedForRate;
  const degNeededForRate = chartAxesMode
    ? chartAxesMode === 'FAT_SNF_DEGREE'
    : config.degreeUsedForRate;

  if ((config.fatRequired || config.fatUsedForRate) && fatRaw === null) {
    errorCode = errorCode || 'MISSING_REQUIRED_MEASUREMENT';
    errors.push('Fat % is required by this dairy configuration.');
  }
  if ((config.snfRequired || snfNeededForRate) && snfRaw === null) {
    errorCode = errorCode || 'MISSING_REQUIRED_MEASUREMENT';
    errors.push(
      chartAxesMode && !config.snfRequired
        ? `SNF % is required by the active ${milkCategory} '${chartAxesMode}' rate chart.`
        : 'SNF % is required by this dairy configuration.'
    );
  }
  if ((config.degreeRequired || degNeededForRate) && degRaw === null) {
    errorCode = errorCode || 'MISSING_REQUIRED_MEASUREMENT';
    errors.push(
      chartAxesMode && !config.degreeRequired
        ? `Degree (CLR) is required by the active ${milkCategory} '${chartAxesMode}' rate chart.`
        : 'Degree (CLR) is required by this dairy configuration.'
    );
  }

  // Biological / configured range checks
  const fatMin = config.fatMin ?? (milkCategory === 'COW' ? 2.5 : 4.5);
  const fatMax = config.fatMax ?? (milkCategory === 'COW' ? 8.0 : 15.0);
  if (fatRaw !== null && (fatRaw < fatMin || fatRaw > fatMax)) {
    errorCode = errorCode || 'MEASUREMENT_OUT_OF_BOUNDS';
    errors.push(`Fat percentage ${fatRaw}% is out of bounds [${fatMin}% - ${fatMax}%] for ${milkCategory} milk.`);
  }

  const snfMin = config.snfMin ?? (milkCategory === 'COW' ? 7.0 : 7.5);
  const snfMax = config.snfMax ?? (milkCategory === 'COW' ? 11.0 : 12.5);
  if (snfRaw !== null && (snfRaw < snfMin || snfRaw > snfMax)) {
    errorCode = errorCode || 'MEASUREMENT_OUT_OF_BOUNDS';
    errors.push(`SNF percentage ${snfRaw}% is out of bounds [${snfMin}% - ${snfMax}%] for ${milkCategory} milk.`);
  }

  const degMin = config.degreeMin ?? 15.0;
  const degMax = config.degreeMax ?? 45.0;
  if (degRaw !== null && (degRaw < degMin || degRaw > degMax)) {
    errorCode = errorCode || 'MEASUREMENT_OUT_OF_BOUNDS';
    errors.push(`Degree (CLR) ${degRaw} is out of bounds [${degMin} - ${degMax}].`);
  }

  return {
    isValid: errors.length === 0,
    errorCode,
    errors,
    normalized: {
      weightLiters: Math.round((weight + Number.EPSILON) * 100) / 100,
      fatPercentage: fatRaw !== null ? Math.round((fatRaw + Number.EPSILON) * 10) / 10 : null,
      snfPercentage: snfRaw !== null ? Math.round((snfRaw + Number.EPSILON) * 10) / 10 : null,
      degreeValue: degRaw !== null ? Math.round((degRaw + Number.EPSILON) * 10) / 10 : null,
    },
  };
}

export interface RateChartCandidateMetadata {
  chartId?: string | null;
  id?: string | null;
  versionId?: string | null;
  name?: string | null;
  title?: string | null;
  milkCategory?: string | null;
  axesMode?: PricingAxesMode | string | null;
  pricingType?: string | null;
  versionNumber?: number | null;
  version?: number | null;
  status?: string | null;
  lifecycleStatus?: string | null;
  versionStatus?: string | null;
  isActive?: boolean | null;
  isApproved?: boolean | null;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  effectiveDate?: string | null;
  centerId?: string | null;
  centerScope?: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC' | string | null;
  isOrganizationWide?: boolean | null;
}

export type RateChartIneligibilityReason =
  | 'NONE'
  | 'CATEGORY_MISMATCH'
  | 'INACTIVE_OR_DRAFT'
  | 'NOT_APPROVED'
  | 'NOT_YET_EFFECTIVE'
  | 'EXPIRED';

export interface RateChartCandidateValidityResult {
  isEligible: boolean;
  reason: RateChartIneligibilityReason;
  message?: string;
  normalizedStatus: string;
}

const INACTIVE_RATE_CHART_STATUSES = new Set([
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'SUPERSEDED',
  'ARCHIVED',
  'DEACTIVATED',
  'INACTIVE',
  'CANCELLED',
]);

const LIVE_RATE_CHART_STATUSES = new Set(['PUBLISHED', 'ACTIVE']);

function extractIsoDatePrefix(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return match && match[1] ? match[1] : null;
}

export function normalizeChartPricingAxesMode(raw?: string | null): PricingAxesMode | null {
  if (!raw || typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if (upper === 'FAT_ONLY' || upper === 'FAT_SNF' || upper === 'FAT_SNF_DEGREE') {
    return upper;
  }
  return null;
}

/**
 * Evaluates whether a rate chart item is active, approved, published, matching category,
 * and currently within its [effectiveFrom, effectiveTo] date window.
 */
export function evaluateRateChartEligibility(
  chart: RateChartCandidateMetadata | null | undefined,
  options?: {
    milkCategory?: MilkCategory | 'COW' | 'BUFFALO';
    referenceDate?: string;
  }
): RateChartCandidateValidityResult {
  if (!chart) {
    return {
      isEligible: false,
      reason: 'INACTIVE_OR_DRAFT',
      message: 'Rate chart metadata is missing.',
      normalizedStatus: 'MISSING',
    };
  }

  const targetCat = options?.milkCategory ? String(options.milkCategory).toUpperCase() : null;
  const chartCat = chart.milkCategory ? String(chart.milkCategory).toUpperCase() : null;
  if (targetCat && chartCat && chartCat !== targetCat) {
    return {
      isEligible: false,
      reason: 'CATEGORY_MISMATCH',
      message: `Chart category '${chartCat}' does not match selected category '${targetCat}'.`,
      normalizedStatus: String(chart.lifecycleStatus || chart.versionStatus || chart.status || 'UNKNOWN').toUpperCase(),
    };
  }

  const lifecycleToken = String(chart.lifecycleStatus || chart.versionStatus || '').trim().toUpperCase();
  const statusToken = String(chart.status || '').trim().toUpperCase();
  const primaryStatus = lifecycleToken || statusToken || (chart.isActive === false ? 'INACTIVE' : 'ACTIVE');

  if (chart.isActive === false) {
    return {
      isEligible: false,
      reason: 'INACTIVE_OR_DRAFT',
      message: 'Rate chart is deactivated or inactive.',
      normalizedStatus: primaryStatus,
    };
  }

  if (lifecycleToken && (INACTIVE_RATE_CHART_STATUSES.has(lifecycleToken) || !LIVE_RATE_CHART_STATUSES.has(lifecycleToken))) {
    return {
      isEligible: false,
      reason: 'INACTIVE_OR_DRAFT',
      message: `Rate chart version status '${lifecycleToken}' is not published/active.`,
      normalizedStatus: lifecycleToken,
    };
  }

  if (statusToken && (INACTIVE_RATE_CHART_STATUSES.has(statusToken) || !LIVE_RATE_CHART_STATUSES.has(statusToken))) {
    return {
      isEligible: false,
      reason: 'INACTIVE_OR_DRAFT',
      message: `Rate chart status '${statusToken}' is not active/published.`,
      normalizedStatus: statusToken,
    };
  }

  if (chart.isApproved === false) {
    return {
      isEligible: false,
      reason: 'NOT_APPROVED',
      message: 'Rate chart version is not approved.',
      normalizedStatus: primaryStatus,
    };
  }

  const refDate =
    extractIsoDatePrefix(options?.referenceDate) ||
    new Date().toISOString().slice(0, 10);
  const fromDate = extractIsoDatePrefix(chart.effectiveFrom || chart.effectiveDate);
  const toDate = extractIsoDatePrefix(chart.effectiveTo);

  if (fromDate && fromDate > refDate) {
    return {
      isEligible: false,
      reason: 'NOT_YET_EFFECTIVE',
      message: `Rate chart becomes effective on ${fromDate} (current date ${refDate}).`,
      normalizedStatus: primaryStatus,
    };
  }

  if (toDate && toDate < refDate) {
    return {
      isEligible: false,
      reason: 'EXPIRED',
      message: `Rate chart expired on ${toDate} (current date ${refDate}).`,
      normalizedStatus: primaryStatus,
    };
  }

  return {
    isEligible: true,
    reason: 'NONE',
    normalizedStatus: primaryStatus,
  };
}

export interface RateChartSelectionResult<T extends RateChartCandidateMetadata> {
  chart: T | null;
  scopeUsed: 'CENTER_SPECIFIC' | 'ORGANIZATION_WIDE' | 'NONE';
  availabilityState: 'AVAILABLE' | 'MISSING' | 'EXPIRED' | 'NOT_YET_EFFECTIVE' | 'INACTIVE_ONLY';
  unavailableReason: string | null;
  rejectedCandidates: Array<{
    chart: T;
    reason: RateChartIneligibilityReason;
    message?: string;
  }>;
}

/**
 * Selects the authoritative active approved effective rate chart for a milk category.
 * Precedence:
 *   1. Valid active published center-specific chart for verified centerId (highest version).
 *   2. Valid active published organization-wide chart (highest version).
 *   3. No chart — returns explicit unavailability state & reason without picking draft/rejected/expired charts.
 */
export function selectActiveRateChartForCategory<T extends RateChartCandidateMetadata>(
  charts: readonly T[] | null | undefined,
  options: {
    milkCategory: MilkCategory | 'COW' | 'BUFFALO';
    centerId?: string | null;
    referenceDate?: string;
  }
): RateChartSelectionResult<T> {
  const targetCat = String(options.milkCategory).toUpperCase() as 'COW' | 'BUFFALO';
  const normalizedCenterId = options.centerId ? String(options.centerId).trim().toLowerCase() : null;
  const list = Array.isArray(charts) ? charts : [];

  const categoryCandidates = list.filter(
    (c) => String(c?.milkCategory || '').trim().toUpperCase() === targetCat
  );

  const rejectedCandidates: Array<{
    chart: T;
    reason: RateChartIneligibilityReason;
    message?: string;
  }> = [];

  const eligibleCenter: T[] = [];
  const eligibleOrg: T[] = [];

  for (const candidate of categoryCandidates) {
    const candidateCenter = candidate.centerId ? String(candidate.centerId).trim().toLowerCase() : null;
    if (candidateCenter && (!normalizedCenterId || candidateCenter !== normalizedCenterId)) {
      continue;
    }

    const check = evaluateRateChartEligibility(candidate, {
      milkCategory: targetCat,
      referenceDate: options.referenceDate,
    });
    if (!check.isEligible) {
      rejectedCandidates.push({
        chart: candidate,
        reason: check.reason,
        message: check.message,
      });
      continue;
    }

    if (candidateCenter && normalizedCenterId && candidateCenter === normalizedCenterId) {
      eligibleCenter.push(candidate);
    } else if (!candidateCenter) {
      eligibleOrg.push(candidate);
    }
  }

  const byVersionDesc = (a: T, b: T): number =>
    Number(b.versionNumber ?? b.version ?? 0) - Number(a.versionNumber ?? a.version ?? 0);

  if (eligibleCenter.length > 0) {
    eligibleCenter.sort(byVersionDesc);
    return {
      chart: eligibleCenter[0] ?? null,
      scopeUsed: 'CENTER_SPECIFIC',
      availabilityState: 'AVAILABLE',
      unavailableReason: null,
      rejectedCandidates,
    };
  }

  if (eligibleOrg.length > 0) {
    eligibleOrg.sort(byVersionDesc);
    return {
      chart: eligibleOrg[0] ?? null,
      scopeUsed: 'ORGANIZATION_WIDE',
      availabilityState: 'AVAILABLE',
      unavailableReason: null,
      rejectedCandidates,
    };
  }

  if (rejectedCandidates.some((r) => r.reason === 'EXPIRED')) {
    return {
      chart: null,
      scopeUsed: 'NONE',
      availabilityState: 'EXPIRED',
      unavailableReason: `Active ${targetCat} rate chart has expired. Publish/activate a current ${targetCat} chart before collecting.`,
      rejectedCandidates,
    };
  }
  if (rejectedCandidates.some((r) => r.reason === 'NOT_YET_EFFECTIVE')) {
    return {
      chart: null,
      scopeUsed: 'NONE',
      availabilityState: 'NOT_YET_EFFECTIVE',
      unavailableReason: `Scheduled ${targetCat} rate chart is not effective yet. Wait for effective date or activate a current chart.`,
      rejectedCandidates,
    };
  }
  if (rejectedCandidates.length > 0) {
    return {
      chart: null,
      scopeUsed: 'NONE',
      availabilityState: 'INACTIVE_ONLY',
      unavailableReason: `No active approved published ${targetCat} rate chart is available (only draft, unapproved, or deactivated versions exist).`,
      rejectedCandidates,
    };
  }

  return {
    chart: null,
    scopeUsed: 'NONE',
    availabilityState: 'MISSING',
    unavailableReason: `No active approved ${targetCat} rate chart is configured/synced for this center or organization.`,
    rejectedCandidates,
  };
}

export type MeasurementFieldRequirementMode =
  | 'REQUIRED_FOR_RATE'
  | 'REQUIRED_GLOBAL'
  | 'OPTIONAL'
  | 'SNF_HELPER'
  | 'INCOMPATIBLE_DISABLED'
  | 'DISABLED';

export interface CategoryMeasurementRequirements {
  milkCategory: 'COW' | 'BUFFALO';
  hasActiveChart: boolean;
  chartStatus: 'AVAILABLE' | 'MISSING' | 'EXPIRED' | 'NOT_YET_EFFECTIVE' | 'INACTIVE_ONLY';
  chartStatusMessage: string | null;
  chartAxesMode: PricingAxesMode | null;
  compatibility: ChartAxesCompatibilityResult;
  isCollectionBlocked: boolean;
  blockReason: string | null;

  fatEnabled: boolean;
  fatRequired: boolean;
  fatUsedForRate: boolean;
  fatMode: MeasurementFieldRequirementMode;

  snfEnabled: boolean;
  snfRequiredByGlobal: boolean;
  snfUsedForRate: boolean;
  snfRequired: boolean;
  snfMode: MeasurementFieldRequirementMode;
  snfIncompatibleMissingCapture: boolean;

  degreeEnabled: boolean;
  degreeRequiredByGlobal: boolean;
  degreeUsedForRate: boolean;
  degreeRequired: boolean;
  degreeMode: MeasurementFieldRequirementMode;
  degreeIncompatibleMissingCapture: boolean;
}

/**
 * Resolves exact UI & validation requirements by combining:
 *   A. Global DairyMeasurementConfigDTO (authoritative capture availability & global mandatory flags)
 *   B. Category-Specific Active Approved Rate Chart (authoritative pricing axesMode for COW / BUFFALO)
 */
export function resolveCategoryMeasurementRequirements(params: {
  config: Pick<
    DairyMeasurementConfigDTO,
    | 'fatEnabled'
    | 'fatRequired'
    | 'fatUsedForRate'
    | 'snfEnabled'
    | 'snfRequired'
    | 'snfUsedForRate'
    | 'degreeEnabled'
    | 'degreeRequired'
    | 'degreeUsedForRate'
  >;
  chart: RateChartCandidateMetadata | null | undefined;
  milkCategory: MilkCategory | 'COW' | 'BUFFALO';
  referenceDate?: string;
  autoDeriveSnfFromClr?: boolean;
}): CategoryMeasurementRequirements {
  const targetCat = String(params.milkCategory).toUpperCase() as 'COW' | 'BUFFALO';
  const cfg = params.config;

  const eligibility = params.chart
    ? evaluateRateChartEligibility(params.chart, {
        milkCategory: targetCat,
        referenceDate: params.referenceDate,
      })
    : null;

  const hasActiveChart = Boolean(params.chart && eligibility?.isEligible);
  const chartStatus: CategoryMeasurementRequirements['chartStatus'] = hasActiveChart
    ? 'AVAILABLE'
    : eligibility?.reason === 'EXPIRED'
    ? 'EXPIRED'
    : eligibility?.reason === 'NOT_YET_EFFECTIVE'
    ? 'NOT_YET_EFFECTIVE'
    : params.chart
    ? 'INACTIVE_ONLY'
    : 'MISSING';

  const chartStatusMessage = hasActiveChart
    ? null
    : eligibility?.message ||
      `No active approved published ${targetCat} rate chart is configured.`;

  const resolvedAxes =
    hasActiveChart && params.chart
      ? normalizeChartPricingAxesMode(params.chart.axesMode) || 'FAT_SNF'
      : null;

  const compatibility: ChartAxesCompatibilityResult = resolvedAxes
    ? validateChartAxesAgainstMeasurementConfig(resolvedAxes, cfg)
    : { isCompatible: true };

  const fatEnabled = cfg.fatEnabled !== false;
  const snfEnabled = Boolean(cfg.snfEnabled);
  const degreeEnabled = Boolean(cfg.degreeEnabled);

  const snfUsedForRate = resolvedAxes
    ? resolvedAxes === 'FAT_SNF' || resolvedAxes === 'FAT_SNF_DEGREE'
    : false;
  const degreeUsedForRate = resolvedAxes ? resolvedAxes === 'FAT_SNF_DEGREE' : false;

  const snfRequiredByGlobal = Boolean(snfEnabled && cfg.snfRequired);
  const degreeRequiredByGlobal = Boolean(degreeEnabled && cfg.degreeRequired);

  const snfIncompatibleMissingCapture = Boolean(snfUsedForRate && !snfEnabled);
  const degreeIncompatibleMissingCapture = Boolean(degreeUsedForRate && !degreeEnabled);

  const fatRequired = Boolean(cfg.fatRequired || cfg.fatUsedForRate || hasActiveChart);
  const snfRequired = Boolean(snfRequiredByGlobal || snfUsedForRate);
  const degreeRequired = Boolean(degreeRequiredByGlobal || degreeUsedForRate);

  const fatMode: MeasurementFieldRequirementMode = !fatEnabled
    ? 'INCOMPATIBLE_DISABLED'
    : fatRequired
    ? 'REQUIRED_FOR_RATE'
    : 'OPTIONAL';

  const snfMode: MeasurementFieldRequirementMode = snfIncompatibleMissingCapture
    ? 'INCOMPATIBLE_DISABLED'
    : !snfEnabled
    ? 'DISABLED'
    : snfUsedForRate
    ? 'REQUIRED_FOR_RATE'
    : snfRequiredByGlobal
    ? 'REQUIRED_GLOBAL'
    : 'OPTIONAL';

  const degreeMode: MeasurementFieldRequirementMode = degreeIncompatibleMissingCapture
    ? 'INCOMPATIBLE_DISABLED'
    : !degreeEnabled
    ? params.autoDeriveSnfFromClr && snfEnabled
      ? 'SNF_HELPER'
      : 'DISABLED'
    : degreeUsedForRate
    ? 'REQUIRED_FOR_RATE'
    : degreeRequiredByGlobal
    ? 'REQUIRED_GLOBAL'
    : 'OPTIONAL';

  let blockReason: string | null = null;
  if (!hasActiveChart) {
    blockReason = chartStatusMessage;
  } else if (!compatibility.isCompatible) {
    const missingLabel =
      compatibility.requiredField === 'DEGREE'
        ? 'Degree (CLR)'
        : compatibility.requiredField === 'SNF'
        ? 'SNF %'
        : 'Fat %';
    blockReason = `Configuration mismatch: Active ${targetCat} chart uses '${resolvedAxes}' (requires ${missingLabel}), but ${missingLabel} capture is disabled in global measurement settings. Enable ${missingLabel} in Measurement Configuration before collecting.`;
  }

  return {
    milkCategory: targetCat,
    hasActiveChart,
    chartStatus,
    chartStatusMessage,
    chartAxesMode: resolvedAxes,
    compatibility,
    isCollectionBlocked: Boolean(blockReason),
    blockReason,
    fatEnabled,
    fatRequired,
    fatUsedForRate: hasActiveChart ? true : Boolean(cfg.fatUsedForRate),
    fatMode,
    snfEnabled,
    snfRequiredByGlobal,
    snfUsedForRate,
    snfRequired,
    snfMode,
    snfIncompatibleMissingCapture,
    degreeEnabled,
    degreeRequiredByGlobal,
    degreeUsedForRate,
    degreeRequired,
    degreeMode,
    degreeIncompatibleMissingCapture,
  };
}
