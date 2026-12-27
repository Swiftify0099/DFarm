// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// ONE AUTHORITATIVE MILK PRICING ENGINE (SHARED CONTRACT FOR BACKEND & KIOSK)
// ==============================================================================

import { multiplyDecimalHalfUp, roundHalfUp } from './rounding.js';
import { resolveRateChartAxesMode, type PricingAxesMode } from './measurement.js';

export interface AuthoritativeRateCellInput {
  fat: number;
  snf?: number | null;
  degree?: number | null;
  ratePerLiter: number;
}

export interface AuthoritativeRateChartInput {
  chartId: string;
  versionId: string;
  versionNumber: number;
  milkCategory: 'COW' | 'BUFFALO';
  pricingType: 'GRID' | 'TWO_AXIS_FORMULA' | 'TOTAL_SOLIDS_FORMULA' | 'FORMULA';
  axesMode?: PricingAxesMode;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  baseRate?: number | null;
  baseFat?: number | null;
  baseSnf?: number | null;
  baseDegree?: number | null;
  fatFactor?: number | null;
  snfFactor?: number | null;
  degreeFactor?: number | null;
  fatMin?: number | null;
  fatMax?: number | null;
  snfMin?: number | null;
  snfMax?: number | null;
  degreeMin?: number | null;
  degreeMax?: number | null;
  cells?: AuthoritativeRateCellInput[];
}

export interface AuthoritativeGlobalPolicyInput {
  globalRatePolicyId?: string;
  globalRatePolicyVersionId?: string;
  globalRatePolicyType?: string;
  procurementFloorRate?: number;
  fatSnfPolicyId?: string;
  fatSnfPolicyVersionId?: string;
  roundingPolicy?: 'NEAREST_TWO_DECIMALS' | 'ROUND_DOWN' | 'ROUND_UP';
  fatAdjustmentRules?: Array<{ minFat: number; maxFat: number; deductionPerPoint: number; description?: string }>;
  snfAdjustmentRules?: Array<{ minSnf: number; maxSnf: number; deductionPerPoint: number; description?: string }>;
}

export type AuthoritativeCalculationRule =
  | 'EXACT_FAT_ONLY_CELL'
  | 'EXACT_FAT_SNF_MATRIX_CELL'
  | 'EXACT_FAT_SNF_DEGREE_CELL'
  | 'TWO_AXIS_FORMULA'
  | 'TOTAL_SOLIDS_FORMULA';

export interface AuthoritativePriceResult {
  isValid: boolean;
  errorCode?: string;
  errorMessage?: string;
  rateChartId: string;
  rateChartVersionId: string;
  rateChartVersion: number;
  axesMode: PricingAxesMode;
  milkCategory: 'COW' | 'BUFFALO';
  fatPercentage: number | null;
  snfPercentage: number | null;
  degreeValue: number | null;
  weightLiters: number;
  baseRatePerLiter: number;
  qualityDeductionApplied: number;
  procurementFloorApplied: boolean;
  procurementFloorRate?: number;
  ratePerLiter: number;
  totalAmount: number;
  calculationRule: AuthoritativeCalculationRule;
  roundingMethod: 'NEAREST_TWO_DECIMALS' | 'ROUND_DOWN' | 'ROUND_UP';
  roundingMode: 'ROUND_HALF_UP_2_DECIMALS' | 'ROUND_DOWN' | 'ROUND_UP';
}

function roundAxis1(val: number): number {
  return roundHalfUp(val, 1);
}

/**
 * Deterministic, floating-point-safe pricing engine shared across:
 *   - Backend Online Milk Intake
 *   - Backend Offline Bulk Sync Validation
 *   - Backend Rate Chart Preview
 *   - Collection App Online & Offline Calculations
 *
 * Guarantees identical results given identical inputs, chart snapshot, and policy snapshot.
 * Never interpolates or guesses missing matrix cells.
 */
export function calculateAuthoritativeMilkPrice(params: {
  chart: AuthoritativeRateChartInput;
  milkCategory: 'COW' | 'BUFFALO';
  weightLiters: number;
  fatPercentage: number;
  snfPercentage?: number | null;
  degreeValue?: number | null;
  /** @deprecated Ignored for authoritative pricing; the rate chart's own `axesMode` always governs pricing axes. */
  axesModeOverride?: PricingAxesMode;
  globalPolicy?: AuthoritativeGlobalPolicyInput | null;
}): AuthoritativePriceResult {
  const { chart, milkCategory, weightLiters, globalPolicy } = params;
  const axesResolution = resolveRateChartAxesMode({
    chartId: chart.chartId,
    versionId: chart.versionId,
    versionNumber: chart.versionNumber,
    milkCategory: chart.milkCategory,
    axesMode: chart.axesMode,
    pricingType: chart.pricingType,
    baseFat: chart.baseFat,
    fatFactor: chart.fatFactor,
    baseSnf: chart.baseSnf,
    snfFactor: chart.snfFactor,
    baseDegree: chart.baseDegree,
    degreeFactor: chart.degreeFactor,
    cells: chart.cells,
  });

  const resolvedAxesMode: PricingAxesMode = axesResolution.axesMode || 'FAT_SNF';

  const makeFailure = (errorCode: string, errorMessage: string): AuthoritativePriceResult => ({
    isValid: false,
    errorCode,
    errorMessage,
    rateChartId: chart.chartId,
    rateChartVersionId: chart.versionId,
    rateChartVersion: chart.versionNumber,
    axesMode: resolvedAxesMode,
    milkCategory,
    fatPercentage: Number.isFinite(params.fatPercentage) ? roundAxis1(params.fatPercentage) : null,
    snfPercentage:
      params.snfPercentage !== null && params.snfPercentage !== undefined && Number.isFinite(params.snfPercentage)
        ? roundAxis1(params.snfPercentage)
        : null,
    degreeValue:
      params.degreeValue !== null && params.degreeValue !== undefined && Number.isFinite(params.degreeValue)
        ? roundAxis1(params.degreeValue)
        : null,
    weightLiters,
    baseRatePerLiter: 0,
    qualityDeductionApplied: 0,
    procurementFloorApplied: false,
    ratePerLiter: 0,
    totalAmount: 0,
    calculationRule: resolvedAxesMode === 'FAT_ONLY' ? 'EXACT_FAT_ONLY_CELL' : 'EXACT_FAT_SNF_MATRIX_CELL',
    roundingMethod: globalPolicy?.roundingPolicy || 'NEAREST_TWO_DECIMALS',
    roundingMode:
      globalPolicy?.roundingPolicy === 'ROUND_DOWN'
        ? 'ROUND_DOWN'
        : globalPolicy?.roundingPolicy === 'ROUND_UP'
        ? 'ROUND_UP'
        : 'ROUND_HALF_UP_2_DECIMALS',
  });

  if (!axesResolution.isResolved || !axesResolution.axesMode) {
    return makeFailure(
      axesResolution.errorCode || 'LEGACY_RATE_CHART_AXES_UNCONFIGURED',
      axesResolution.errorMessage || `Rate chart v${chart.versionNumber} does not specify valid pricing axes.`
    );
  }

  const axesMode: PricingAxesMode = axesResolution.axesMode;

  if (!Number.isFinite(weightLiters) || weightLiters <= 0) {
    return makeFailure('INVALID_NET_WEIGHT', 'Milk weight/quantity must be a finite positive number.');
  }
  if (!Number.isFinite(params.fatPercentage) || params.fatPercentage <= 0) {
    return makeFailure('INVALID_FINANCIAL_VALUES', 'Fat percentage must be a finite positive number.');
  }
  if (chart.milkCategory !== milkCategory) {
    return makeFailure(
      'MILK_CATEGORY_MISMATCH',
      `Rate chart category ${chart.milkCategory} does not match intake category ${milkCategory}.`
    );
  }

  const roundedFat = roundAxis1(params.fatPercentage);
  const hasSnf = params.snfPercentage !== null && params.snfPercentage !== undefined;
  const roundedSnf = hasSnf && Number.isFinite(params.snfPercentage!) ? roundAxis1(params.snfPercentage!) : null;
  const hasDeg = params.degreeValue !== null && params.degreeValue !== undefined;
  const roundedDeg = hasDeg && Number.isFinite(params.degreeValue!) ? roundAxis1(params.degreeValue!) : null;

  if (axesMode !== 'FAT_ONLY' && (roundedSnf === null || roundedSnf <= 0)) {
    return makeFailure('MISSING_REQUIRED_MEASUREMENT', `SNF % is required for ${axesMode} pricing mode.`);
  }
  if (axesMode === 'FAT_SNF_DEGREE' && (roundedDeg === null || roundedDeg <= 0)) {
    return makeFailure('MISSING_REQUIRED_MEASUREMENT', 'Degree (CLR) is required for FAT_SNF_DEGREE pricing mode.');
  }

  // Version bounds checks (strictly scoped to axes used by the chart)
  if (chart.fatMin !== null && chart.fatMin !== undefined && roundedFat < chart.fatMin) {
    return makeFailure('FAT_SNF_OUT_OF_BOUNDS', `Fat ${roundedFat}% is below chart minimum ${chart.fatMin}%.`);
  }
  if (chart.fatMax !== null && chart.fatMax !== undefined && roundedFat > chart.fatMax) {
    return makeFailure('FAT_SNF_OUT_OF_BOUNDS', `Fat ${roundedFat}% exceeds chart maximum ${chart.fatMax}%.`);
  }
  if (axesMode !== 'FAT_ONLY' && roundedSnf !== null) {
    if (chart.snfMin !== null && chart.snfMin !== undefined && roundedSnf < chart.snfMin) {
      return makeFailure('FAT_SNF_OUT_OF_BOUNDS', `SNF ${roundedSnf}% is below chart minimum ${chart.snfMin}%.`);
    }
    if (chart.snfMax !== null && chart.snfMax !== undefined && roundedSnf > chart.snfMax) {
      return makeFailure('FAT_SNF_OUT_OF_BOUNDS', `SNF ${roundedSnf}% exceeds chart maximum ${chart.snfMax}%.`);
    }
  }
  if (axesMode === 'FAT_SNF_DEGREE' && roundedDeg !== null) {
    if (chart.degreeMin !== null && chart.degreeMin !== undefined && roundedDeg < chart.degreeMin) {
      return makeFailure('FAT_SNF_OUT_OF_BOUNDS', `Degree (CLR) ${roundedDeg} is below chart minimum ${chart.degreeMin}.`);
    }
    if (chart.degreeMax !== null && chart.degreeMax !== undefined && roundedDeg > chart.degreeMax) {
      return makeFailure('FAT_SNF_OUT_OF_BOUNDS', `Degree (CLR) ${roundedDeg} exceeds chart maximum ${chart.degreeMax}.`);
    }
  }

  let baseRatePerLiter = 0;
  let calculationRule: AuthoritativeCalculationRule = 'EXACT_FAT_SNF_MATRIX_CELL';

  if (chart.pricingType === 'GRID') {
    const cells = chart.cells || [];
    if (cells.length === 0) {
      return makeFailure(
        'RATE_CELL_NOT_FOUND',
        `Rate chart v${chart.versionNumber} has no configured matrix cells.`
      );
    }

    let matched: AuthoritativeRateCellInput | undefined;
    if (axesMode === 'FAT_ONLY') {
      calculationRule = 'EXACT_FAT_ONLY_CELL';
      matched =
        cells.find(
          (c) =>
            Math.abs(roundAxis1(c.fat) - roundedFat) < 0.05 &&
            (c.snf === null || c.snf === undefined) &&
            (c.degree === null || c.degree === undefined)
        ) ||
        cells.find((c) => Math.abs(roundAxis1(c.fat) - roundedFat) < 0.05 && (c.snf === null || c.snf === undefined));
    } else if (axesMode === 'FAT_SNF_DEGREE') {
      calculationRule = 'EXACT_FAT_SNF_DEGREE_CELL';
      matched = cells.find(
        (c) =>
          Math.abs(roundAxis1(c.fat) - roundedFat) < 0.05 &&
          c.snf !== null &&
          c.snf !== undefined &&
          Math.abs(roundAxis1(c.snf) - roundedSnf!) < 0.05 &&
          c.degree !== null &&
          c.degree !== undefined &&
          Math.abs(roundAxis1(c.degree) - roundedDeg!) < 0.05
      );
    } else {
      calculationRule = 'EXACT_FAT_SNF_MATRIX_CELL';
      matched = cells.find(
        (c) =>
          Math.abs(roundAxis1(c.fat) - roundedFat) < 0.05 &&
          c.snf !== null &&
          c.snf !== undefined &&
          Math.abs(roundAxis1(c.snf) - roundedSnf!) < 0.05 &&
          (c.degree === null || c.degree === undefined)
      );
    }

    if (!matched || !Number.isFinite(matched.ratePerLiter) || matched.ratePerLiter <= 0) {
      const axisDesc =
        axesMode === 'FAT_ONLY'
          ? `Fat=${roundedFat}%`
          : axesMode === 'FAT_SNF_DEGREE'
          ? `Fat=${roundedFat}%, SNF=${roundedSnf}%, Degree=${roundedDeg}`
          : `Fat=${roundedFat}%, SNF=${roundedSnf}%`;

      let hint = '';
      if (axesMode === 'FAT_SNF_DEGREE') {
        const degCells = cells.filter((c) => c.degree !== null && c.degree !== undefined && Number.isFinite(c.degree));
        if (degCells.length === 0) {
          hint = ` Chart v${chart.versionNumber} uses FAT_SNF_DEGREE axes, but its cells have no Degree (CLR) axis values. Publish a FAT_SNF_DEGREE rate chart with Degree slices or use a FAT_SNF rate chart.`;
        } else {
          const sameFatDegSnfs = Array.from(
            new Set(
              degCells
                .filter(
                  (c) =>
                    Math.abs(roundAxis1(c.fat) - roundedFat) < 0.05 &&
                    c.snf !== null &&
                    c.snf !== undefined &&
                    Math.abs(roundAxis1(c.degree!) - roundedDeg!) < 0.05
                )
                .map((c) => roundAxis1(c.snf!))
            )
          ).sort((a, b) => Math.abs(a - roundedSnf!) - Math.abs(b - roundedSnf!));

          if (sameFatDegSnfs.length > 0) {
            const nearest = sameFatDegSnfs.slice(0, 2).sort((a, b) => a - b).map((v) => `${v}%`).join(', ');
            hint = ` Nearest configured SNF values at Fat=${roundedFat}%, Degree=${roundedDeg}: ${nearest}. Add this cell or publish a Formula rate chart (Formula + Auto Matrix) for continuous 0.1-step matching.`;
          } else {
            const availableDegrees = Array.from(new Set(degCells.map((c) => roundAxis1(c.degree!))))
              .sort((a, b) => Math.abs(a - roundedDeg!) - Math.abs(b - roundedDeg!));
            if (availableDegrees.length > 0 && !availableDegrees.some((d) => Math.abs(d - roundedDeg!) < 0.05)) {
              const nearestDeg = availableDegrees.slice(0, 2).sort((a, b) => a - b).join(', ');
              hint = ` Nearest configured Degree (CLR) values in v${chart.versionNumber}: ${nearestDeg}. Add this Degree slice or publish a Formula rate chart.`;
            } else {
              hint = ` GRID charts match exact discrete coordinates only. Add this cell or publish a Formula rate chart (Formula + Auto Matrix) for continuous matching.`;
            }
          }
        }
      } else if (axesMode === 'FAT_SNF' && roundedSnf !== null) {
        const sameFatSnfs = Array.from(
          new Set(
            cells
              .filter(
                (c) =>
                  Math.abs(roundAxis1(c.fat) - roundedFat) < 0.05 &&
                  c.snf !== null &&
                  c.snf !== undefined
              )
              .map((c) => roundAxis1(c.snf!))
          )
        ).sort((a, b) => Math.abs(a - roundedSnf) - Math.abs(b - roundedSnf));
        if (sameFatSnfs.length > 0) {
          const nearest = sameFatSnfs.slice(0, 2).sort((a, b) => a - b).map((v) => `${v}%`).join(', ');
          hint = ` Nearest configured SNF values at Fat=${roundedFat}%: ${nearest}. Add this cell or publish a Formula rate chart (Formula + Auto Matrix) for continuous 0.1-step matching.`;
        }
      }

      return makeFailure(
        'RATE_CELL_NOT_FOUND',
        `No approved rate cell found for ${milkCategory} at ${axisDesc} in rate chart v${chart.versionNumber}.${hint}`
      );
    }
    baseRatePerLiter = roundHalfUp(matched.ratePerLiter, 2);
  } else if (chart.pricingType === 'TWO_AXIS_FORMULA' || chart.pricingType === 'FORMULA') {
    calculationRule = 'TWO_AXIS_FORMULA';
    const baseRate = chart.baseRate ?? null;
    const baseFat = chart.baseFat ?? null;
    const fatFactor = chart.fatFactor ?? null;
    const baseSnf = chart.baseSnf ?? null;
    const snfFactor = chart.snfFactor ?? null;

    if (
      baseRate === null ||
      !Number.isFinite(baseRate) ||
      baseRate <= 0 ||
      baseFat === null ||
      !Number.isFinite(baseFat) ||
      fatFactor === null ||
      !Number.isFinite(fatFactor) ||
      fatFactor <= 0
    ) {
      return makeFailure(
        'INVALID_FORMULA_DEFINITION',
        `Formula rate chart v${chart.versionNumber} is missing valid baseRate (> 0), baseFat, or fatFactor (> 0).`
      );
    }

    let calculated = baseRate + (roundedFat - baseFat) * fatFactor;
    if (axesMode !== 'FAT_ONLY') {
      if (baseSnf === null || !Number.isFinite(baseSnf) || snfFactor === null || !Number.isFinite(snfFactor) || snfFactor < 0) {
        return makeFailure(
          'INVALID_FORMULA_DEFINITION',
          `Formula rate chart v${chart.versionNumber} is missing valid baseSnf or snfFactor (>= 0).`
        );
      }
      calculated += (roundedSnf! - baseSnf) * snfFactor;
    }
    if (axesMode === 'FAT_SNF_DEGREE') {
      const baseDegree = chart.baseDegree ?? null;
      const degreeFactor = chart.degreeFactor ?? null;
      if (
        baseDegree === null ||
        !Number.isFinite(baseDegree) ||
        degreeFactor === null ||
        !Number.isFinite(degreeFactor) ||
        degreeFactor <= 0
      ) {
        return makeFailure(
          'INVALID_FORMULA_DEFINITION',
          `Formula rate chart v${chart.versionNumber} is missing required baseDegree or degreeFactor (> 0) for FAT_SNF_DEGREE mode.`
        );
      }
      calculated += (roundedDeg! - baseDegree) * degreeFactor;
    }

    baseRatePerLiter = roundHalfUp(calculated, 2);
    if (!Number.isFinite(baseRatePerLiter) || baseRatePerLiter <= 0) {
      return makeFailure(
        'INVALID_RATE_CALCULATION',
        `Calculated rate (${baseRatePerLiter}) is non-positive for ${milkCategory}.`
      );
    }
  } else if (chart.pricingType === 'TOTAL_SOLIDS_FORMULA') {
    calculationRule = 'TOTAL_SOLIDS_FORMULA';
    const fatFactor = chart.fatFactor ?? null;
    const snfFactor = chart.snfFactor ?? null;
    if (
      fatFactor === null ||
      !Number.isFinite(fatFactor) ||
      fatFactor <= 0 ||
      (axesMode !== 'FAT_ONLY' && (snfFactor === null || !Number.isFinite(snfFactor) || snfFactor < 0))
    ) {
      return makeFailure(
        'INVALID_FORMULA_DEFINITION',
        `Total Solids formula rate chart v${chart.versionNumber} is missing valid fatFactor (> 0) or snfFactor (>= 0).`
      );
    }
    let calculated = roundedFat * fatFactor;
    if (axesMode !== 'FAT_ONLY' && snfFactor !== null && roundedSnf !== null) {
      calculated += roundedSnf * snfFactor;
    }
    if (axesMode === 'FAT_SNF_DEGREE') {
      const degreeFactor = chart.degreeFactor ?? null;
      if (degreeFactor === null || !Number.isFinite(degreeFactor) || degreeFactor <= 0 || roundedDeg === null) {
        return makeFailure(
          'INVALID_FORMULA_DEFINITION',
          `Total Solids formula rate chart v${chart.versionNumber} is missing required degreeFactor (> 0) for FAT_SNF_DEGREE mode.`
        );
      }
      calculated += roundedDeg * degreeFactor;
    }
    baseRatePerLiter = roundHalfUp(calculated, 2);
    if (!Number.isFinite(baseRatePerLiter) || baseRatePerLiter <= 0) {
      return makeFailure(
        'INVALID_RATE_CALCULATION',
        `Calculated rate (${baseRatePerLiter}) is non-positive for ${milkCategory}.`
      );
    }
  } else {
    return makeFailure(
      'UNSUPPORTED_PRICING_MODEL',
      `Rate chart pricing type '${chart.pricingType}' is unsupported.`
    );
  }

  // Apply Global FAT/SNF adjustments & rounding policy (exact decimal precision; only adjust axes active on chart)
  let currentRate = baseRatePerLiter;
  let qualityDeduction = 0;
  const roundingMethod = globalPolicy?.roundingPolicy || 'NEAREST_TWO_DECIMALS';

  if (globalPolicy) {
    for (const rule of globalPolicy.fatAdjustmentRules || []) {
      if (roundedFat >= rule.minFat && roundedFat <= rule.maxFat && rule.deductionPerPoint > 0) {
        qualityDeduction = roundHalfUp(qualityDeduction + rule.deductionPerPoint, 2);
      }
    }
    if (axesMode !== 'FAT_ONLY' && roundedSnf !== null) {
      for (const rule of globalPolicy.snfAdjustmentRules || []) {
        if (roundedSnf >= rule.minSnf && roundedSnf <= rule.maxSnf && rule.deductionPerPoint > 0) {
          qualityDeduction = roundHalfUp(qualityDeduction + rule.deductionPerPoint, 2);
        }
      }
    }
    currentRate = Math.max(0, roundHalfUp(currentRate - qualityDeduction, 2));

    if (roundingMethod === 'ROUND_DOWN') {
      currentRate = Math.floor(currentRate * 100 + 1e-9) / 100;
    } else if (roundingMethod === 'ROUND_UP') {
      currentRate = Math.ceil(currentRate * 100 - 1e-9) / 100;
    } else {
      currentRate = roundHalfUp(currentRate, 2);
    }
  }

  // Apply Authorized Procurement Price Floor (if configured)
  let floorApplied = false;
  const floorRate = globalPolicy?.procurementFloorRate;
  if (floorRate !== undefined && Number.isFinite(floorRate) && floorRate > 0 && currentRate < floorRate) {
    currentRate = roundHalfUp(floorRate, 2);
    floorApplied = true;
  }

  if (!Number.isFinite(currentRate) || currentRate <= 0) {
    return makeFailure('INVALID_RATE_CALCULATION', `Final rate (${currentRate}) must be positive.`);
  }

  // Exact integer/BigInt paise calculation (zero floating-point drift)
  const totalAmount = multiplyDecimalHalfUp(weightLiters, currentRate, 2);

  return {
    isValid: true,
    rateChartId: chart.chartId,
    rateChartVersionId: chart.versionId,
    rateChartVersion: chart.versionNumber,
    axesMode,
    milkCategory,
    fatPercentage: roundedFat,
    snfPercentage: axesMode !== 'FAT_ONLY' ? roundedSnf : null,
    degreeValue: axesMode === 'FAT_SNF_DEGREE' ? roundedDeg : null,
    weightLiters,
    baseRatePerLiter,
    qualityDeductionApplied: qualityDeduction,
    procurementFloorApplied: floorApplied,
    procurementFloorRate: floorRate,
    ratePerLiter: currentRate,
    totalAmount,
    calculationRule,
    roundingMethod,
    roundingMode:
      roundingMethod === 'ROUND_DOWN'
        ? 'ROUND_DOWN'
        : roundingMethod === 'ROUND_UP'
        ? 'ROUND_UP'
        : 'ROUND_HALF_UP_2_DECIMALS',
  };
}
