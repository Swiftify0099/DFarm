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
export declare const DEFAULT_DAIRY_MEASUREMENT_CONFIG: Omit<DairyMeasurementConfigDTO, 'organizationId'>;
/**
 * @deprecated Global configuration controls capture capabilities only; each milk category's active
 * approved Rate Chart is the sole authority for pricing axes. Retained only for legacy serialization compatibility.
 */
export declare function derivePricingAxesMode(config: Pick<DairyMeasurementConfigDTO, 'fatUsedForRate' | 'snfUsedForRate' | 'degreeUsedForRate' | 'snfEnabled' | 'degreeEnabled'>): PricingAxesMode;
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
/**
 * Resolves a rate chart's authoritative PricingAxesMode solely from the chart/version itself
 * (explicit `axesMode`, verified formula definition/factors, or consistent matrix cells).
 * Never infers axes from global dairy measurement configuration.
 */
export declare function resolveRateChartAxesMode(chart: RateChartAxesResolutionInput | null | undefined): RateChartAxesResolutionResult;
/**
 * Category-aware compatibility check between a milk category's active rate chart axes
 * and the global measurement capture configuration.
 *
 * Allows COW (`FAT_SNF_DEGREE`) and BUFFALO (`FAT_SNF`) charts to coexist whenever
 * the global capture config enables Fat, SNF, and Degree — while failing closed with
 * `RATE_CHART_REQUIRES_DISABLED_MEASUREMENT` if a chart requires a globally disabled field.
 */
export declare function validateChartAxesAgainstMeasurementConfig(chartAxesMode: PricingAxesMode, config: Pick<DairyMeasurementConfigDTO, 'fatEnabled' | 'snfEnabled' | 'degreeEnabled'>, context?: Omit<RateChartConflictDetails, 'requiredAxes' | 'disabledField'>): ChartAxesCompatibilityResult;
export declare function validateMeasurementConfigDefinition(cfg: Partial<DairyMeasurementConfigDTO>): string[];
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
    config: Pick<DairyMeasurementConfigDTO, 'fatEnabled' | 'fatRequired' | 'snfEnabled' | 'snfRequired' | 'degreeEnabled' | 'degreeRequired' | 'fatMin' | 'fatMax' | 'snfMin' | 'snfMax' | 'degreeMin' | 'degreeMax'> & Partial<Pick<DairyMeasurementConfigDTO, 'fatUsedForRate' | 'snfUsedForRate' | 'degreeUsedForRate' | 'degreeFieldMeaning' | 'degreeUnit'>>;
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
export declare function validateMeasurementCaptureAgainstConfig(params: CaptureMeasurementValidationParams): MeasurementValidationOutput;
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
    errorCode?: 'LEGACY_RATE_CHART_AXES_UNCONFIGURED' | 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT' | 'MILK_CATEGORY_MISMATCH' | 'MISSING_REQUIRED_MEASUREMENT';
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
export declare function validateCategoryPricingMeasurements(params: CategoryPricingValidationParams): CategoryPricingValidationOutput;
/**
 * Orchestrates Layer 1 (global capture validation) and optional Layer 2 (category pricing validation).
 * Global `*UsedForRate` flags are never treated as a substitute for chart axes.
 */
export declare function validateMeasurementInputsAgainstConfig(params: CaptureMeasurementValidationParams & {
    /** Active rate chart axes for the selected milk category. */
    chartAxesMode?: PricingAxesMode;
    /** Optional full chart metadata for rich conflict diagnostics and category pricing validation. */
    chart?: CategoryPricingValidationParams['chart'];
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
export declare function resolveCategoryMeasurementRequirements(params: {
    config: Pick<DairyMeasurementConfigDTO, 'fatEnabled' | 'fatRequired' | 'snfEnabled' | 'snfRequired' | 'degreeEnabled' | 'degreeRequired'> & Partial<Pick<DairyMeasurementConfigDTO, 'fatUsedForRate' | 'snfUsedForRate' | 'degreeUsedForRate' | 'organizationId' | 'centerId'>>;
    chart: (RateChartCandidateMetadata & RateChartAxesResolutionInput) | null | undefined;
    milkCategory: MilkCategory | 'COW' | 'BUFFALO';
    referenceDate?: string;
    autoDeriveSnfFromClr?: boolean;
}): CategoryMeasurementRequirements;
//# sourceMappingURL=measurement.d.ts.map