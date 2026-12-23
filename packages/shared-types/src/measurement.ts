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
