import type { PricingAxesMode } from './measurement.js';
export type RateChartMilkCategory = 'COW' | 'BUFFALO';
export interface RateAxisBounds {
    fat: {
        min: number;
        max: number;
    };
    snf: {
        min: number;
        max: number;
    };
    degree: {
        min: number;
        max: number;
    };
}
export interface RateChartBuilderCell {
    fatPercentage: number;
    snfPercentage: number | null;
    degreePercentage: number | null;
    ratePerUnit: number;
}
export interface EditableRateMatrixCell {
    id: string;
    fatPercentage: string;
    snfPercentage: string;
    degreePercentage: string;
    ratePerUnit: string;
    confidence?: number | null;
    status: 'VALID' | 'UNCERTAIN' | 'MISSING' | 'INVALID';
    reasons: string[];
}
export interface MeasurementBoundsOverride {
    fatMin?: number | null;
    fatMax?: number | null;
    snfMin?: number | null;
    snfMax?: number | null;
    degreeMin?: number | null;
    degreeMax?: number | null;
}
export declare function getRateMatrixAxisBounds(category: RateChartMilkCategory, override?: MeasurementBoundsOverride | null): RateAxisBounds;
export declare function buildRateAxisSeries(minVal: number, maxVal: number, stepVal: number, maxCount?: number): number[];
export declare function makeRateCellKey(fat: number, snf: number | null, degree: number | null): string;
export interface AutoFormulaCellParams {
    axesMode: PricingAxesMode;
    baseRate: number;
    baseFat: number;
    baseSnf?: number | null;
    baseDegree?: number | null;
    fatFactor: number;
    snfFactor?: number | null;
    degreeFactor?: number | null;
    minFloorRate?: number | null;
    fat: number;
    snf?: number | null;
    degree?: number | null;
}
export declare function computeAutoBuilderCellRate(params: AutoFormulaCellParams): number;
export interface GenerateAutoMatrixParams {
    milkCategory: RateChartMilkCategory;
    axesMode: PricingAxesMode;
    baseRate: number;
    baseFat: number;
    baseSnf?: number | null;
    baseDegree?: number | null;
    fatFactor: number;
    snfFactor?: number | null;
    degreeFactor?: number | null;
    minFloorRate?: number | null;
    minFat: number;
    maxFat: number;
    fatStep: number;
    minSnf?: number | null;
    maxSnf?: number | null;
    snfStep?: number | null;
    minDegree?: number | null;
    maxDegree?: number | null;
    degreeStep?: number | null;
    maxCells?: number;
}
export interface GeneratedAutoMatrixResult {
    fatValues: number[];
    snfValues: number[];
    degreeValues: number[];
    cells: RateChartBuilderCell[];
    errors: string[];
}
export declare function generateAutoRateMatrix(params: GenerateAutoMatrixParams): GeneratedAutoMatrixResult;
export declare function revalidateEditableRateRows(rows: EditableRateMatrixCell[], milkCategory: RateChartMilkCategory, axesMode: PricingAxesMode, boundsOverride?: MeasurementBoundsOverride | null): {
    rows: EditableRateMatrixCell[];
    summary: {
        totalCells: number;
        validCount: number;
        uncertainCount: number;
        missingCount: number;
        invalidCount: number;
        duplicateCount: number;
    };
};
export interface RateMatrixCompletenessSummary {
    axesMode: PricingAxesMode;
    actualCellCount: number;
    expectedCellCount: number;
    uniqueCoordinateCount: number;
    fatRowCount: number;
    snfColumnCount: number;
    fatValues: number[];
    snfValues: number[];
    degreeValues: number[];
    inferredFatStep: number | null;
    inferredSnfStep: number | null;
    inferredDegreeStep: number | null;
    duplicateCount: number;
    missingCount: number;
    unexpectedCoordinateCount: number;
    duplicateCoordinatesSample: string[];
    missingCoordinatesSample: string[];
    unexpectedCoordinatesSample: string[];
    isComplete: boolean;
}
export interface ExpectedRateMatrixAxes {
    fatValues?: number[] | null;
    snfValues?: number[] | null;
    degreeValues?: number[] | null;
}
/**
 * Deterministic matrix completeness analyzer for OCR review & publish validation.
 * Checks expected vs actual cells (e.g. 41 Fat × 11 SNF = 451), unique/duplicate/missing/unexpected coordinates
 * without ever inventing or interpolating missing values.
 */
export declare function analyzeRateMatrixCompleteness(cells: Array<{
    fatPercentage?: number | null;
    snfPercentage?: number | null;
    degreePercentage?: number | null;
    fat?: number | null;
    snf?: number | null;
    degree?: number | null;
}>, axesMode: PricingAxesMode, maxSample?: number, expectedAxes?: ExpectedRateMatrixAxes | null): RateMatrixCompletenessSummary;
/**
 * Detects milk category from printed document title/text across Marathi, Hindi, Devanagari, and English.
 * Returns null if neither or both categories are ambiguously detected.
 */
export declare function detectMilkCategoryFromDocumentText(text?: string | null): 'COW' | 'BUFFALO' | null;
//# sourceMappingURL=rateChartBuilder.d.ts.map