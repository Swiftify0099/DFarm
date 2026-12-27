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
  /** @deprecated Fat is permanently compulsory and always used for rate calculation; global *UsedForRate flags carry no pricing-axis authority. */
  fatUsedForRate: boolean;

  snfEnabled: boolean;
  snfRequired: boolean;
  /** @deprecated Preserved only for backward compatibility; each category's active approved rate chart independently determines whether SNF is used for pricing. */
  snfUsedForRate: boolean;

  /**
   * Degree = Corrected Lactometer Reading (CLR) in Lactometer Degrees (standard IS 10083, 18.0-38.0 / 15.0-45.0).
   * Matches MilkAnalyzerDriver frame field CLR=... and milk_collections.clr_density.
   */
  degreeEnabled: boolean;
  degreeRequired: boolean;
  /** @deprecated Preserved only for backward compatibility; each category's active approved rate chart independently determines whether Degree is used for pricing. */
  degreeUsedForRate: boolean;
  degreeFieldMeaning: DegreeFieldMeaning;
  degreeUnit: 'CLR';

  /** @deprecated Global pricingAxesMode has no pricing authority; each category's active approved rate chart owns pricing axes. */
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

/**
 * @deprecated Global configuration controls capture capabilities only; each milk category's active
 * approved Rate Chart is the sole authority for pricing axes. Retained only for legacy serialization compatibility.
 */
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

export interface RateChartConflictDetails {
  milkCategory?: MilkCategory | 'COW' | 'BUFFALO' | string | null;
  rateChartId?: string | null;
  rateChartVersionId?: string | null;
  rateChartVersion?: number | null;
  requiredAxes: PricingAxesMode;
  disabledField: 'FAT' | 'SNF' | 'DEGREE';
  organizationId?: string | null;
  centerId?: string | null;
  scope?: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC';
}

export interface ChartAxesCompatibilityResult {
  isCompatible: boolean;
  errorCode?: 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT';
  requiredField?: 'FAT' | 'SNF' | 'DEGREE';
  reason?: string;
  details?: RateChartConflictDetails;
}

export interface RateChartAxesResolutionInput {
  chartId?: string | null;
  id?: string | null;
  versionId?: string | null;
  versionNumber?: number | null;
  version?: number | null;
  milkCategory?: string | null;
  axesMode?: PricingAxesMode | string | null;
  pricingType?: string | null;
  baseFat?: number | null;
  fatFactor?: number | null;
  baseSnf?: number | null;
  snfFactor?: number | null;
  baseDegree?: number | null;
  degreeFactor?: number | null;
  formulaDefinition?: {
    axesMode?: PricingAxesMode | string | null;
    baseFat?: number | null;
    fatFactor?: number | null;
    baseSnf?: number | null;
    snfFactor?: number | null;
    baseDegree?: number | null;
    degreeFactor?: number | null;
  } | null;
  cells?: Array<{
    fat?: number | null;
    snf?: number | null;
    degree?: number | null;
  }> | null;
}

export interface RateChartAxesResolutionResult {
  isResolved: boolean;
  axesMode: PricingAxesMode | null;
  source: 'EXPLICIT' | 'FORMULA_DEFINITION' | 'CELLS' | 'UNRESOLVED';
  errorCode?: 'LEGACY_RATE_CHART_AXES_UNCONFIGURED';
  errorMessage?: string;
}

function inferAxesFromCells(
  cells?: Array<{ fat?: number | null; snf?: number | null; degree?: number | null }> | null
): PricingAxesMode | null {
  if (!Array.isArray(cells) || cells.length === 0) return null;
  const allHaveValidFat = cells.every((c) => c && c.fat !== null && c.fat !== undefined && Number.isFinite(Number(c.fat)));
  if (!allHaveValidFat) return null;

  const hasAnyDeg = cells.some((c) => c.degree !== null && c.degree !== undefined && Number.isFinite(Number(c.degree)));
  const allHaveDeg = cells.every((c) => c.degree !== null && c.degree !== undefined && Number.isFinite(Number(c.degree)));
  const hasAnySnf = cells.some((c) => c.snf !== null && c.snf !== undefined && Number.isFinite(Number(c.snf)));
  const allHaveSnf = cells.every((c) => c.snf !== null && c.snf !== undefined && Number.isFinite(Number(c.snf)));

  if (allHaveDeg && allHaveSnf) return 'FAT_SNF_DEGREE';
  if (!hasAnyDeg && allHaveSnf) return 'FAT_SNF';
  if (!hasAnyDeg && !hasAnySnf) return 'FAT_ONLY';
  return null;
}

/**
 * Resolves a rate chart's authoritative PricingAxesMode solely from the chart/version itself
 * (explicit `axesMode`, verified formula definition/factors, or consistent matrix cells).
 * Never infers axes from global dairy measurement configuration.
 */
export function resolveRateChartAxesMode(
  chart: RateChartAxesResolutionInput | null | undefined
): RateChartAxesResolutionResult {
  if (!chart) {
    return {
      isResolved: false,
      axesMode: null,
      source: 'UNRESOLVED',
      errorCode: 'LEGACY_RATE_CHART_AXES_UNCONFIGURED',
      errorMessage: 'Rate chart metadata is missing; pricing axes cannot be resolved.',
    };
  }

  const explicit = normalizeChartPricingAxesMode(chart.axesMode);
  if (explicit) {
    return { isResolved: true, axesMode: explicit, source: 'EXPLICIT' };
  }

  const formulaExplicit = normalizeChartPricingAxesMode(chart.formulaDefinition?.axesMode);
  if (formulaExplicit) {
    return { isResolved: true, axesMode: formulaExplicit, source: 'FORMULA_DEFINITION' };
  }

  const pricingType = String(chart.pricingType || '').toUpperCase();
  const baseDegree = chart.baseDegree ?? chart.formulaDefinition?.baseDegree;
  const degreeFactor = chart.degreeFactor ?? chart.formulaDefinition?.degreeFactor;
  const baseSnf = chart.baseSnf ?? chart.formulaDefinition?.baseSnf;
  const snfFactor = chart.snfFactor ?? chart.formulaDefinition?.snfFactor;

  const hasDegreeFormula =
    (degreeFactor !== null && degreeFactor !== undefined && Number.isFinite(Number(degreeFactor)) && Number(degreeFactor) > 0) ||
    (baseDegree !== null && baseDegree !== undefined && Number.isFinite(Number(baseDegree)));
  const hasSnfFormula =
    (snfFactor !== null && snfFactor !== undefined && Number.isFinite(Number(snfFactor)) && Number(snfFactor) > 0) ||
    (baseSnf !== null && baseSnf !== undefined && Number.isFinite(Number(baseSnf)));

  if (pricingType === 'TWO_AXIS_FORMULA' || pricingType === 'FORMULA' || pricingType === 'TOTAL_SOLIDS_FORMULA') {
    if (hasDegreeFormula && hasSnfFormula) {
      return { isResolved: true, axesMode: 'FAT_SNF_DEGREE', source: 'FORMULA_DEFINITION' };
    }
    if (!hasDegreeFormula && hasSnfFormula) {
      return { isResolved: true, axesMode: 'FAT_SNF', source: 'FORMULA_DEFINITION' };
    }
    const cellInferred = inferAxesFromCells(chart.cells);
    if (cellInferred) {
      return { isResolved: true, axesMode: cellInferred, source: 'CELLS' };
    }
  } else {
    const cellInferred = inferAxesFromCells(chart.cells);
    if (cellInferred) {
      return { isResolved: true, axesMode: cellInferred, source: 'CELLS' };
    }
  }

  const ver = chart.versionNumber ?? chart.version;
  return {
    isResolved: false,
    axesMode: null,
    source: 'UNRESOLVED',
    errorCode: 'LEGACY_RATE_CHART_AXES_UNCONFIGURED',
    errorMessage: `Rate chart${ver ? ` v${ver}` : ''} does not have an explicit pricing axesMode and its axes could not be reliably inferred from verified formula definition or cells. Update the chart version with explicit axesMode ('FAT_ONLY', 'FAT_SNF', or 'FAT_SNF_DEGREE').`,
  };
}

/**
 * Category-aware compatibility check between a milk category's active rate chart axes
 * and the global measurement capture configuration.
 *
 * Allows COW (`FAT_SNF_DEGREE`) and BUFFALO (`FAT_SNF`) charts to coexist whenever
 * the global capture config enables Fat, SNF, and Degree — while failing closed with
 * `RATE_CHART_REQUIRES_DISABLED_MEASUREMENT` if a chart requires a globally disabled field.
 */
export function validateChartAxesAgainstMeasurementConfig(
  chartAxesMode: PricingAxesMode,
  config: Pick<DairyMeasurementConfigDTO, 'fatEnabled' | 'snfEnabled' | 'degreeEnabled'>,
  context?: Omit<RateChartConflictDetails, 'requiredAxes' | 'disabledField'>
): ChartAxesCompatibilityResult {
  const buildDetails = (disabledField: 'FAT' | 'SNF' | 'DEGREE'): RateChartConflictDetails => ({
    ...(context || {}),
    requiredAxes: chartAxesMode,
    disabledField,
    scope: context?.scope ?? (context?.centerId ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE'),
  });

  if (config.fatEnabled === false) {
    return {
      isCompatible: false,
      errorCode: 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT',
      requiredField: 'FAT',
      reason: `Rate chart '${chartAxesMode}' requires Fat %, which is permanently required and cannot be disabled.`,
      details: buildDetails('FAT'),
    };
  }
  if ((chartAxesMode === 'FAT_SNF' || chartAxesMode === 'FAT_SNF_DEGREE') && !config.snfEnabled) {
    return {
      isCompatible: false,
      errorCode: 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT',
      requiredField: 'SNF',
      reason: `Rate chart '${chartAxesMode}' requires SNF %, but SNF capture is disabled in global measurement configuration.`,
      details: buildDetails('SNF'),
    };
  }
  if (chartAxesMode === 'FAT_SNF_DEGREE' && !config.degreeEnabled) {
    return {
      isCompatible: false,
      errorCode: 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT',
      requiredField: 'DEGREE',
      reason: `Rate chart 'FAT_SNF_DEGREE' requires Degree (CLR), but Degree capture is disabled in global measurement configuration.`,
      details: buildDetails('DEGREE'),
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
  if (cfg.degreeRequired && !cfg.degreeEnabled) {
    errors.push('degreeRequired cannot be true when degreeEnabled is false.');
  }
  if (cfg.degreeFieldMeaning !== undefined && cfg.degreeFieldMeaning !== 'CLR_LACTOMETER_DEGREE') {
    errors.push("degreeFieldMeaning must remain 'CLR_LACTOMETER_DEGREE'.");
  }
  if (cfg.degreeUnit !== undefined && cfg.degreeUnit !== 'CLR') {
    errors.push("degreeUnit must remain 'CLR'.");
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
  conflictDetails?: RateChartConflictDetails;
  normalized: {
    weightLiters: number;
    fatPercentage: number | null;
    snfPercentage: number | null;
    degreeValue: number | null;
    internalClrValue?: number | null;
  };
}

export interface CaptureMeasurementValidationParams {
  config: Pick<
    DairyMeasurementConfigDTO,
    | 'fatEnabled'
    | 'fatRequired'
    | 'snfEnabled'
    | 'snfRequired'
    | 'degreeEnabled'
    | 'degreeRequired'
    | 'fatMin'
    | 'fatMax'
    | 'snfMin'
    | 'snfMax'
    | 'degreeMin'
    | 'degreeMax'
  > &
    Partial<Pick<DairyMeasurementConfigDTO, 'fatUsedForRate' | 'snfUsedForRate' | 'degreeUsedForRate' | 'degreeFieldMeaning' | 'degreeUnit'>>;
  milkCategory: MilkCategory | 'COW' | 'BUFFALO';
  weightLiters: number;
  fatPercentage?: number | null;
  snfPercentage?: number | null;
  degreeValue?: number | null;
  /** Optional internal CLR reading used solely for on-device SNF derivation when Degree capture is disabled. */
  clrValue?: number | null;
  snfSource?: 'MEASURED' | 'ANALYZER' | 'DERIVED' | 'MANUAL' | string | null;
  allowInternalClrHelper?: boolean;
}

/**
 * Layer 1 Validation — Global Measurement Capture Validation.
 * Validates weight, permanent Fat requirement, SNF/Degree capture availability, independent capture-required flags,
 * numeric validity, biological bounds, CLR unit/meaning, and the internal CLR SNF-derivation helper exception.
 * Never uses global `*UsedForRate` flags to make SNF or Degree mandatory.
 */
export function validateMeasurementCaptureAgainstConfig(
  params: CaptureMeasurementValidationParams
): MeasurementValidationOutput {
  const { config, milkCategory } = params;
  const errors: string[] = [];
  let errorCode: string | undefined;

  if (config.fatEnabled === false || config.fatRequired === false) {
    return {
      isValid: false,
      errorCode: 'DISALLOWED_MEASUREMENT_FIELD',
      errors: ['Fat measurement is permanently compulsory and cannot be disabled or optional.'],
      normalized: { weightLiters: 0, fatPercentage: null, snfPercentage: null, degreeValue: null, internalClrValue: null },
    };
  }

  if (
    (config.degreeFieldMeaning !== undefined && config.degreeFieldMeaning !== 'CLR_LACTOMETER_DEGREE') ||
    (config.degreeUnit !== undefined && config.degreeUnit !== 'CLR')
  ) {
    return {
      isValid: false,
      errorCode: 'INVALID_MEASUREMENT_UNIT',
      errors: ['Degree measurement must keep meaning CLR_LACTOMETER_DEGREE and unit CLR.'],
      normalized: { weightLiters: 0, fatPercentage: null, snfPercentage: null, degreeValue: null, internalClrValue: null },
    };
  }

  const weight = Number(params.weightLiters);
  if (!Number.isFinite(weight) || weight <= 0 || weight > 500) {
    return {
      isValid: false,
      errorCode: 'INVALID_WEIGHT',
      errors: [`Milk weight/quantity must be between 0.01 and 500. Received: ${params.weightLiters}`],
      normalized: { weightLiters: 0, fatPercentage: null, snfPercentage: null, degreeValue: null, internalClrValue: null },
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

  const fatRaw = normalizeOptional(params.fatPercentage, 'Fat %', true);
  const snfRaw = normalizeOptional(params.snfPercentage, 'SNF %', config.snfEnabled);
  const isDerivedSnfHelper =
    config.snfEnabled &&
    (params.allowInternalClrHelper === true || params.snfSource === 'DERIVED' || (params.clrValue !== undefined && params.clrValue !== null));
  const degRaw = normalizeOptional(params.degreeValue, 'Degree (CLR)', config.degreeEnabled || isDerivedSnfHelper);
  const clrHelperRaw = normalizeOptional(params.clrValue, 'Internal CLR Helper', config.snfEnabled);

  if (!config.snfEnabled && snfRaw !== null) {
    errorCode = errorCode || 'DISALLOWED_MEASUREMENT_FIELD';
    errors.push('SNF measurement is disabled in this dairy capture configuration.');
  }
  if (!config.degreeEnabled && degRaw !== null && !(config.snfEnabled && (params.allowInternalClrHelper === true || params.snfSource === 'DERIVED'))) {
    errorCode = errorCode || 'DISALLOWED_MEASUREMENT_FIELD';
    errors.push('Degree (CLR) measurement is disabled in this dairy capture configuration.');
  }
  if (!config.snfEnabled && clrHelperRaw !== null) {
    errorCode = errorCode || 'DISALLOWED_MEASUREMENT_FIELD';
    errors.push('Internal CLR helper for SNF derivation cannot be used when SNF measurement is disabled.');
  }

  // Global capture-required checks ONLY (Fat is permanently compulsory; *UsedForRate flags do not affect capture requirements)
  if (fatRaw === null && !errorCode) {
    errorCode = 'MISSING_REQUIRED_MEASUREMENT';
    errors.push('Fat % is compulsory and missing for this dairy.');
  }
  if (config.snfEnabled && config.snfRequired && snfRaw === null) {
    errorCode = errorCode || 'MISSING_REQUIRED_MEASUREMENT';
    errors.push('SNF % is required by measurement capture configuration.');
  }
  if (config.degreeEnabled && config.degreeRequired && degRaw === null) {
    errorCode = errorCode || 'MISSING_REQUIRED_MEASUREMENT';
    errors.push('Degree (CLR) is required by measurement capture configuration.');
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
  const effectiveClrCheck = degRaw ?? clrHelperRaw;
  if (effectiveClrCheck !== null && (effectiveClrCheck < degMin || effectiveClrCheck > degMax)) {
    errorCode = errorCode || 'MEASUREMENT_OUT_OF_BOUNDS';
    errors.push(`Degree (CLR) ${effectiveClrCheck} is out of bounds [${degMin} - ${degMax}].`);
  }

  const internalClr =
    !config.degreeEnabled && isDerivedSnfHelper
      ? clrHelperRaw ?? degRaw
      : clrHelperRaw;

  return {
    isValid: errors.length === 0,
    errorCode,
    errors,
    normalized: {
      weightLiters: Math.round((weight + Number.EPSILON) * 100) / 100,
      fatPercentage: fatRaw !== null ? Math.round((fatRaw + Number.EPSILON) * 10) / 10 : null,
      snfPercentage: snfRaw !== null ? Math.round((snfRaw + Number.EPSILON) * 10) / 10 : null,
      degreeValue:
        config.degreeEnabled && degRaw !== null ? Math.round((degRaw + Number.EPSILON) * 10) / 10 : null,
      internalClrValue:
        internalClr !== null && internalClr !== undefined
          ? Math.round((internalClr + Number.EPSILON) * 10) / 10
          : null,
    },
  };
}

export interface CategoryPricingValidationParams {
  config: Pick<DairyMeasurementConfigDTO, 'fatEnabled' | 'snfEnabled' | 'degreeEnabled'>;
  chart: RateChartAxesResolutionInput & {
    chartId?: string | null;
    id?: string | null;
    versionId?: string | null;
    versionNumber?: number | null;
    version?: number | null;
    organizationId?: string | null;
    centerId?: string | null;
    centerScope?: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC' | string | null;
    isOrganizationWide?: boolean | null;
  };
  milkCategory: MilkCategory | 'COW' | 'BUFFALO';
  fatPercentage?: number | null;
  snfPercentage?: number | null;
  degreeValue?: number | null;
}

export interface CategoryPricingValidationOutput {
  isValid: boolean;
  errorCode?:
    | 'LEGACY_RATE_CHART_AXES_UNCONFIGURED'
    | 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT'
    | 'MILK_CATEGORY_MISMATCH'
    | 'MISSING_REQUIRED_MEASUREMENT';
  errors: string[];
  axesMode: PricingAxesMode | null;
  conflictDetails?: RateChartConflictDetails;
  pricingInputs: {
    fatPercentage: number | null;
    snfPercentage: number | null;
    degreeValue: number | null;
  };
}

/**
 * Layer 2 Validation — Category-Specific Pricing Validation.
 * Resolves the category chart's own `axesMode`, ensures required axes are enabled for capture,
 * verifies exact readings needed by that chart (`FAT_ONLY`, `FAT_SNF`, `FAT_SNF_DEGREE`),
 * and clips pricing inputs strictly to the chart's axes without mutating captured readings.
 */
export function validateCategoryPricingMeasurements(
  params: CategoryPricingValidationParams
): CategoryPricingValidationOutput {
  const targetCat = String(params.milkCategory).toUpperCase() as 'COW' | 'BUFFALO';
  const chartCat = params.chart.milkCategory ? String(params.chart.milkCategory).toUpperCase() : null;
  if (chartCat && chartCat !== targetCat) {
    return {
      isValid: false,
      errorCode: 'MILK_CATEGORY_MISMATCH',
      errors: [`Rate chart category ${chartCat} does not match selected milk category ${targetCat}.`],
      axesMode: null,
      pricingInputs: { fatPercentage: null, snfPercentage: null, degreeValue: null },
    };
  }

  const axesResolution = resolveRateChartAxesMode(params.chart);
  if (!axesResolution.isResolved || !axesResolution.axesMode) {
    return {
      isValid: false,
      errorCode: 'LEGACY_RATE_CHART_AXES_UNCONFIGURED',
      errors: [axesResolution.errorMessage || 'Rate chart pricing axes are unconfigured.'],
      axesMode: null,
      pricingInputs: { fatPercentage: null, snfPercentage: null, degreeValue: null },
    };
  }

  const axesMode = axesResolution.axesMode;
  const scope: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC' =
    params.chart.centerScope === 'CENTER_SPECIFIC' || (!params.chart.isOrganizationWide && Boolean(params.chart.centerId))
      ? 'CENTER_SPECIFIC'
      : 'ORGANIZATION_WIDE';

  const compatibility = validateChartAxesAgainstMeasurementConfig(axesMode, params.config, {
    milkCategory: targetCat,
    rateChartId: params.chart.chartId ?? params.chart.id ?? null,
    rateChartVersionId: params.chart.versionId ?? null,
    rateChartVersion: params.chart.versionNumber ?? params.chart.version ?? null,
    organizationId: params.chart.organizationId ?? null,
    centerId: params.chart.centerId ?? null,
    scope,
  });

  if (!compatibility.isCompatible) {
    return {
      isValid: false,
      errorCode: 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT',
      errors: [compatibility.reason || `Active ${targetCat} chart requires a globally disabled measurement.`],
      axesMode,
      conflictDetails: compatibility.details,
      pricingInputs: { fatPercentage: null, snfPercentage: null, degreeValue: null },
    };
  }

  const fatNum =
    params.fatPercentage !== null &&
    params.fatPercentage !== undefined &&
    Number.isFinite(Number(params.fatPercentage)) &&
    Number(params.fatPercentage) > 0
      ? Math.round((Number(params.fatPercentage) + Number.EPSILON) * 10) / 10
      : null;
  const snfNum =
    params.snfPercentage !== null &&
    params.snfPercentage !== undefined &&
    Number.isFinite(Number(params.snfPercentage)) &&
    Number(params.snfPercentage) > 0
      ? Math.round((Number(params.snfPercentage) + Number.EPSILON) * 10) / 10
      : null;
  const degNum =
    params.degreeValue !== null &&
    params.degreeValue !== undefined &&
    Number.isFinite(Number(params.degreeValue)) &&
    Number(params.degreeValue) > 0
      ? Math.round((Number(params.degreeValue) + Number.EPSILON) * 10) / 10
      : null;

  const errors: string[] = [];
  if (fatNum === null) {
    errors.push(`Fat % is required for ${targetCat} rate chart (${axesMode}).`);
  }
  if ((axesMode === 'FAT_SNF' || axesMode === 'FAT_SNF_DEGREE') && snfNum === null) {
    errors.push(`SNF % is required for ${targetCat} rate chart (${axesMode}).`);
  }
  if (axesMode === 'FAT_SNF_DEGREE' && degNum === null) {
    errors.push(`Degree (CLR) is required for ${targetCat} rate chart (${axesMode}).`);
  }

  if (errors.length > 0) {
    return {
      isValid: false,
      errorCode: 'MISSING_REQUIRED_MEASUREMENT',
      errors,
      axesMode,
      pricingInputs: { fatPercentage: null, snfPercentage: null, degreeValue: null },
    };
  }

  return {
    isValid: true,
    errors: [],
    axesMode,
    pricingInputs: {
      fatPercentage: fatNum,
      snfPercentage: axesMode === 'FAT_ONLY' ? null : snfNum,
      degreeValue: axesMode === 'FAT_SNF_DEGREE' ? degNum : null,
    },
  };
}

/**
 * Orchestrates Layer 1 (global capture validation) and optional Layer 2 (category pricing validation).
 * Global `*UsedForRate` flags are never treated as a substitute for chart axes.
 */
export function validateMeasurementInputsAgainstConfig(
  params: CaptureMeasurementValidationParams & {
    /** Active rate chart axes for the selected milk category. */
    chartAxesMode?: PricingAxesMode;
    /** Optional full chart metadata for rich conflict diagnostics and category pricing validation. */
    chart?: CategoryPricingValidationParams['chart'];
  }
): MeasurementValidationOutput {
  const captureResult = validateMeasurementCaptureAgainstConfig(params);
  if (!captureResult.isValid) {
    return captureResult;
  }

  const effectiveChart: CategoryPricingValidationParams['chart'] | null = params.chart
    ? {
        ...params.chart,
        axesMode: params.chart.axesMode ?? params.chartAxesMode,
      }
    : params.chartAxesMode
    ? {
        milkCategory: params.milkCategory,
        axesMode: params.chartAxesMode,
      }
    : null;

  if (!effectiveChart) {
    return captureResult;
  }

  const pricingResult = validateCategoryPricingMeasurements({
    config: params.config,
    chart: effectiveChart,
    milkCategory: params.milkCategory,
    fatPercentage: captureResult.normalized.fatPercentage,
    snfPercentage: captureResult.normalized.snfPercentage,
    degreeValue: captureResult.normalized.degreeValue,
  });

  if (!pricingResult.isValid) {
    return {
      isValid: false,
      errorCode: pricingResult.errorCode,
      errors: pricingResult.errors,
      conflictDetails: pricingResult.conflictDetails,
      normalized: captureResult.normalized,
    };
  }

  return captureResult;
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
  axesResolutionErrorCode?: 'LEGACY_RATE_CHART_AXES_UNCONFIGURED';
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
 *   A. Global DairyMeasurementConfigDTO (authoritative capture availability & independent capture-required flags)
 *   B. Category-Specific Active Approved Rate Chart (sole authority for pricing axesMode for COW / BUFFALO)
 */
export function resolveCategoryMeasurementRequirements(params: {
  config: Pick<
    DairyMeasurementConfigDTO,
    | 'fatEnabled'
    | 'fatRequired'
    | 'snfEnabled'
    | 'snfRequired'
    | 'degreeEnabled'
    | 'degreeRequired'
  > &
    Partial<Pick<DairyMeasurementConfigDTO, 'fatUsedForRate' | 'snfUsedForRate' | 'degreeUsedForRate' | 'organizationId' | 'centerId'>>;
  chart: (RateChartCandidateMetadata & RateChartAxesResolutionInput) | null | undefined;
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

  const axesResolution =
    hasActiveChart && params.chart ? resolveRateChartAxesMode(params.chart) : null;

  const resolvedAxes =
    hasActiveChart && axesResolution?.isResolved ? axesResolution.axesMode : null;

  const chartStatusMessage = hasActiveChart
    ? axesResolution && !axesResolution.isResolved
      ? axesResolution.errorMessage || `Active ${targetCat} chart has unconfigured legacy pricing axes.`
      : null
    : eligibility?.message ||
      `No active approved published ${targetCat} rate chart is configured.`;

  const compatibility: ChartAxesCompatibilityResult = resolvedAxes
    ? validateChartAxesAgainstMeasurementConfig(resolvedAxes, cfg, {
        milkCategory: targetCat,
        rateChartId: params.chart?.chartId ?? params.chart?.id ?? null,
        rateChartVersionId: params.chart?.versionId ?? null,
        rateChartVersion: params.chart?.versionNumber ?? params.chart?.version ?? null,
        organizationId: cfg.organizationId ?? null,
        centerId: params.chart?.centerId ?? cfg.centerId ?? null,
        scope:
          params.chart?.centerScope === 'CENTER_SPECIFIC' || (!params.chart?.isOrganizationWide && Boolean(params.chart?.centerId))
            ? 'CENTER_SPECIFIC'
            : 'ORGANIZATION_WIDE',
      })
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

  // Fat is permanently compulsory regardless of stale input flags
  const fatRequired = true;
  const snfRequired = Boolean(snfRequiredByGlobal || snfUsedForRate);
  const degreeRequired = Boolean(degreeRequiredByGlobal || degreeUsedForRate);

  const fatMode: MeasurementFieldRequirementMode = !fatEnabled
    ? 'INCOMPATIBLE_DISABLED'
    : 'REQUIRED_FOR_RATE';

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
  } else if (axesResolution && !axesResolution.isResolved) {
    blockReason = axesResolution.errorMessage || chartStatusMessage;
  } else if (!compatibility.isCompatible) {
    const missingLabel =
      compatibility.requiredField === 'DEGREE'
        ? 'Degree (CLR)'
        : compatibility.requiredField === 'SNF'
        ? 'SNF %'
        : 'Fat %';
    blockReason = `Configuration conflict (${compatibility.errorCode || 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT'}): Active ${targetCat} chart uses '${resolvedAxes}' (requires ${missingLabel}), but ${missingLabel} capture is disabled in global measurement settings. Enable ${missingLabel} in Measurement Configuration or publish a compatible ${targetCat} rate chart.`;
  }

  return {
    milkCategory: targetCat,
    hasActiveChart,
    chartStatus,
    chartStatusMessage,
    chartAxesMode: resolvedAxes,
    axesResolutionErrorCode: axesResolution && !axesResolution.isResolved ? axesResolution.errorCode : undefined,
    compatibility,
    isCollectionBlocked: Boolean(blockReason),
    blockReason,
    fatEnabled,
    fatRequired,
    fatUsedForRate: true,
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
