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
//# sourceMappingURL=measurement.d.ts.map