import { MilkCategory } from './enums.js';
export type PricingAxesMode = 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE';
export type DegreeFieldMeaning = 'CLR_LACTOMETER_DEGREE';
export type MeasurementConfigSource = 'ACTIVE_TENANT_CONFIG' | 'ACTIVE_CONTROL_PLANE_CONFIG' | 'PLATFORM_DEFAULT' | 'SCHEMA_NOT_READY' | 'DATABASE_UNAVAILABLE';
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
export declare const DEFAULT_DAIRY_MEASUREMENT_CONFIG: Omit<DairyMeasurementConfigDTO, 'organizationId'>;
export declare function derivePricingAxesMode(config: Pick<DairyMeasurementConfigDTO, 'fatUsedForRate' | 'snfUsedForRate' | 'degreeUsedForRate' | 'snfEnabled' | 'degreeEnabled'>): PricingAxesMode;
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
export declare function validateChartAxesAgainstMeasurementConfig(chartAxesMode: PricingAxesMode, config: Pick<DairyMeasurementConfigDTO, 'fatEnabled' | 'snfEnabled' | 'degreeEnabled'>): ChartAxesCompatibilityResult;
export declare function validateMeasurementConfigDefinition(cfg: Partial<DairyMeasurementConfigDTO>): string[];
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
export declare function validateMeasurementInputsAgainstConfig(params: {
    config: Pick<DairyMeasurementConfigDTO, 'fatEnabled' | 'fatRequired' | 'fatUsedForRate' | 'snfEnabled' | 'snfRequired' | 'snfUsedForRate' | 'degreeEnabled' | 'degreeRequired' | 'degreeUsedForRate' | 'fatMin' | 'fatMax' | 'snfMin' | 'snfMax' | 'degreeMin' | 'degreeMax'>;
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
}): MeasurementValidationOutput;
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
export type RateChartIneligibilityReason = 'NONE' | 'CATEGORY_MISMATCH' | 'INACTIVE_OR_DRAFT' | 'NOT_APPROVED' | 'NOT_YET_EFFECTIVE' | 'EXPIRED';
export interface RateChartCandidateValidityResult {
    isEligible: boolean;
    reason: RateChartIneligibilityReason;
    message?: string;
    normalizedStatus: string;
}
export declare function normalizeChartPricingAxesMode(raw?: string | null): PricingAxesMode | null;
/**
 * Evaluates whether a rate chart item is active, approved, published, matching category,
 * and currently within its [effectiveFrom, effectiveTo] date window.
 */
export declare function evaluateRateChartEligibility(chart: RateChartCandidateMetadata | null | undefined, options?: {
    milkCategory?: MilkCategory | 'COW' | 'BUFFALO';
    referenceDate?: string;
}): RateChartCandidateValidityResult;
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
export declare function selectActiveRateChartForCategory<T extends RateChartCandidateMetadata>(charts: readonly T[] | null | undefined, options: {
    milkCategory: MilkCategory | 'COW' | 'BUFFALO';
    centerId?: string | null;
    referenceDate?: string;
}): RateChartSelectionResult<T>;
export type MeasurementFieldRequirementMode = 'REQUIRED_FOR_RATE' | 'REQUIRED_GLOBAL' | 'OPTIONAL' | 'SNF_HELPER' | 'INCOMPATIBLE_DISABLED' | 'DISABLED';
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
export declare function resolveCategoryMeasurementRequirements(params: {
    config: Pick<DairyMeasurementConfigDTO, 'fatEnabled' | 'fatRequired' | 'fatUsedForRate' | 'snfEnabled' | 'snfRequired' | 'snfUsedForRate' | 'degreeEnabled' | 'degreeRequired' | 'degreeUsedForRate'>;
    chart: RateChartCandidateMetadata | null | undefined;
    milkCategory: MilkCategory | 'COW' | 'BUFFALO';
    referenceDate?: string;
    autoDeriveSnfFromClr?: boolean;
}): CategoryMeasurementRequirements;
//# sourceMappingURL=measurement.d.ts.map