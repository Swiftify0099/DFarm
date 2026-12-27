import { type PricingAxesMode } from './measurement.js';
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
    fatAdjustmentRules?: Array<{
        minFat: number;
        maxFat: number;
        deductionPerPoint: number;
        description?: string;
    }>;
    snfAdjustmentRules?: Array<{
        minSnf: number;
        maxSnf: number;
        deductionPerPoint: number;
        description?: string;
    }>;
}
export type AuthoritativeCalculationRule = 'EXACT_FAT_ONLY_CELL' | 'EXACT_FAT_SNF_MATRIX_CELL' | 'EXACT_FAT_SNF_DEGREE_CELL' | 'TWO_AXIS_FORMULA' | 'TOTAL_SOLIDS_FORMULA';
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
export declare function calculateAuthoritativeMilkPrice(params: {
    chart: AuthoritativeRateChartInput;
    milkCategory: 'COW' | 'BUFFALO';
    weightLiters: number;
    fatPercentage: number;
    snfPercentage?: number | null;
    degreeValue?: number | null;
    /** @deprecated Ignored for authoritative pricing; the rate chart's own `axesMode` always governs pricing axes. */
    axesModeOverride?: PricingAxesMode;
    globalPolicy?: AuthoritativeGlobalPolicyInput | null;
}): AuthoritativePriceResult;
//# sourceMappingURL=pricing.d.ts.map