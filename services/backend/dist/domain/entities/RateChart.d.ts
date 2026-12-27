import { type AuthoritativeCalculationRule, type PricingAxesMode, type RateChartAxesResolutionResult } from '@dfarm/shared-types';
export interface RateMatrixCell {
    fat: number;
    snf?: number | null;
    degree?: number | null;
    ratePerLiter: number;
}
export interface RateChartProps {
    id: string;
    organizationId: string;
    centerId?: string | null;
    centerScope?: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC' | string | null;
    name: string;
    milkCategory: 'COW' | 'BUFFALO';
    pricingType: 'GRID' | 'TWO_AXIS_FORMULA' | 'TOTAL_SOLIDS_FORMULA' | 'FORMULA';
    axesMode?: PricingAxesMode;
    version: number;
    versionId: string;
    baseRatePerLiter: number;
    baseFat?: number;
    baseSnf?: number;
    baseDegree?: number;
    fatFactor?: number;
    snfFactor?: number;
    degreeFactor?: number;
    fatMin?: number | null;
    fatMax?: number | null;
    snfMin?: number | null;
    snfMax?: number | null;
    degreeMin?: number | null;
    degreeMax?: number | null;
    cells?: RateMatrixCell[];
    isActive: boolean;
    effectiveFrom: string;
}
export declare class RateChart {
    private props;
    constructor(props: RateChartProps);
    get id(): string;
    get version(): number;
    get versionId(): string;
    get milkCategory(): 'COW' | 'BUFFALO';
    get pricingType(): 'GRID' | 'TWO_AXIS_FORMULA' | 'TOTAL_SOLIDS_FORMULA' | 'FORMULA';
    get centerId(): string | null;
    get centerScope(): 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC';
    get axesMode(): PricingAxesMode | undefined;
    resolveAxesMode(): RateChartAxesResolutionResult;
    requireResolvedAxesMode(): PricingAxesMode;
    toAuthoritativeChartInput(): {
        chartId: string;
        versionId: string;
        versionNumber: number;
        milkCategory: "COW" | "BUFFALO";
        pricingType: "GRID" | "TWO_AXIS_FORMULA" | "TOTAL_SOLIDS_FORMULA" | "FORMULA";
        axesMode: PricingAxesMode | undefined;
        effectiveFrom: string;
        baseRate: number;
        baseFat: number | undefined;
        baseSnf: number | undefined;
        baseDegree: number | undefined;
        fatFactor: number | undefined;
        snfFactor: number | undefined;
        degreeFactor: number | undefined;
        fatMin: number | null | undefined;
        fatMax: number | null | undefined;
        snfMin: number | null | undefined;
        snfMax: number | null | undefined;
        degreeMin: number | null | undefined;
        degreeMax: number | null | undefined;
        cells: RateMatrixCell[];
    };
    calculateRate(fat: number, snf?: number | null, degree?: number | null, _deprecatedAxesModeOverride?: PricingAxesMode): {
        ratePerLiter: number;
        rule: AuthoritativeCalculationRule;
    };
}
//# sourceMappingURL=RateChart.d.ts.map