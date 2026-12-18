export interface BonusEligibilityRuleConfig {
    centerId?: string | null;
    milkCategory: 'ALL' | 'COW' | 'BUFFALO';
    minCollectionLiters: number;
    minActiveDays: number;
    minCollectionCount: number;
    minAvgFat?: number | null;
    minAvgSnf?: number | null;
    fixedAmount: number;
    ratePerLiter: number;
    qualityBonusPerLiter: number;
    bonusPercentage: number;
    isActive?: boolean;
}
export interface BonusSchemeCalculationConfig {
    schemeId: string;
    schemeCode: string;
    name: string;
    schemeType: 'ANNUAL_BONUS' | 'INCENTIVE' | 'FESTIVAL_BONUS' | 'QUALITY_INCENTIVE';
    periodType: 'ANNUAL' | 'HALF_YEARLY' | 'QUARTERLY' | 'CUSTOM';
    financialYear: string;
    startDate: string;
    endDate: string;
    centerId?: string | null;
    milkCategoryFilter: 'ALL' | 'COW' | 'BUFFALO';
    calculationModel: 'FIXED_AMOUNT' | 'PER_LITER' | 'QUALITY_BASED' | 'HYBRID';
    fixedAmountPerFarmer: number;
    ratePerLiter: number;
    minAvgFat?: number | null;
    minAvgSnf?: number | null;
    qualityBonusPerLiter: number;
    bonusPercentage: number;
    maxBonusPerFarmer?: number | null;
    minCollectionLiters: number;
    minActiveDays: number;
    minCollectionCount: number;
    qualityGateMode: 'COMPONENT_ONLY' | 'FULL_SCHEME_GATE';
    missingMeasurementPolicy: 'REJECT_IF_REQUIRED' | 'REQUIRE_ALL_MEASUREMENTS';
    cowRatePerLiter?: number | null;
    buffaloRatePerLiter?: number | null;
    cowQualityBonusPerLiter?: number | null;
    buffaloQualityBonusPerLiter?: number | null;
    cowMinAvgFat?: number | null;
    buffaloMinAvgFat?: number | null;
    cowMinAvgSnf?: number | null;
    buffaloMinAvgSnf?: number | null;
    eligibilityRules?: BonusEligibilityRuleConfig[];
}
export interface BonusCustomerSnapshotInput {
    customerId: string;
    farmerCode?: string | null;
    fullName: string;
    centerId?: string | null;
    centerName?: string | null;
    status: string;
    isDeleted: boolean;
}
export interface BonusCollectionInput {
    id: string;
    centerId: string;
    businessDate: string;
    milkCategory: 'COW' | 'BUFFALO';
    netWeight: number | null;
    fatPercentage: number | null;
    snfPercentage: number | null;
    totalAmount: number | null;
    rateChartVersionId?: string | null;
    measurementConfigVersion?: number | null;
    transactionStatus?: string | null;
}
export interface BonusCalculationOutput {
    customerId: string;
    centerId: string | null;
    eligibleQuantityLiters: number;
    cowLiters: number;
    buffaloLiters: number;
    eligibleDays: number;
    collectionCount: number;
    eligibleMilkAmount: number;
    avgFat: number | null;
    avgSnf: number | null;
    cowAvgFat: number | null;
    buffaloAvgFat: number | null;
    cowAvgSnf: number | null;
    buffaloAvgSnf: number | null;
    missingFatCount: number;
    missingSnfCount: number;
    invalidMeasurementCount: number;
    qualityBasis: string;
    appliedRatePerLiter: number;
    appliedPercentage: number;
    appliedFixedAmount: number;
    fixedComponent: number;
    volumeComponent: number;
    qualityComponent: number;
    percentageComponent: number;
    calculatedAmount: number;
    isEligible: boolean;
    exclusionReason: string | null;
    formulaSummary: string;
    formulaBreakdown: Record<string, any>;
    collectionsSnapshot: Record<string, any>;
    snapshotHash: string;
}
export declare function computeBonusSnapshotHash(payload: {
    schemeConfig: BonusSchemeCalculationConfig;
    customer: BonusCustomerSnapshotInput;
    collectionsSnapshot: Record<string, any>;
    formulaBreakdown: Record<string, any>;
}): string;
/**
 * Deterministic Annual Bonus & Incentive Calculation Engine.
 *
 * Documented Formulas (Commercial ROUND_HALF_UP to 2 decimal places via BigInt arithmetic):
 *   - FIXED_AMOUNT:
 *       bonus = roundHalfUp(fixedAmountPerFarmer, 2)
 *   - PER_LITER:
 *       bonus = multiplyDecimalHalfUp(totalLiters, ratePerLiter, 2)
 *             + (bonusPercentage > 0 ? multiplyDecimalHalfUp(eligibleMilkAmount, bonusPercentage / 100, 2) : 0)
 *       (Supports Cow/Buffalo-specific rates when configured:
 *        cowLiters * cowRatePerLiter + buffaloLiters * buffaloRatePerLiter)
 *   - QUALITY_BASED:
 *       Requires quality benchmarks (avgFat >= minAvgFat and/or avgSnf >= minAvgSnf) with
 *       zero silent substitution for missing FAT/SNF readings.
 *       bonus = multiplyDecimalHalfUp(totalLiters, qualityBonusPerLiter, 2)
 *             + (bonusPercentage > 0 ? multiplyDecimalHalfUp(eligibleMilkAmount, bonusPercentage / 100, 2) : 0)
 *   - HYBRID:
 *       fixedComponent = roundHalfUp(fixedAmountPerFarmer, 2)
 *       volumeComponent = per-liter volume bonus (category-aware)
 *       qualityComponent + percentageComponent = awarded when quality benchmarks pass;
 *       if qualityGateMode === 'FULL_SCHEME_GATE', failing quality excludes the entire bonus.
 *   - Optional maxBonusPerFarmer cap: min(calculatedAmount, maxBonusPerFarmer).
 *
 * Missing/Invalid Measurement Guarantees:
 *   - Missing FAT or SNF is NEVER substituted with 0.
 *   - Weighted averages are computed strictly over collections with valid non-null readings.
 *   - When FAT or SNF is required by the scheme's quality rules or policy, missing readings
 *     mark the allocation INELIGIBLE with an explicit exclusion reason.
 */
export declare function calculateFarmerBonusAllocation(params: {
    schemeConfig: BonusSchemeCalculationConfig;
    customer: BonusCustomerSnapshotInput;
    collections: readonly BonusCollectionInput[];
}): BonusCalculationOutput;
/**
 * Reproduces an allocation calculation strictly from stored historical snapshots
 * without reading mutable current customer profile or rate-chart tables.
 */
export declare function reproduceCalculationFromSnapshot(snapshot: {
    schemeConfigSnapshot: BonusSchemeCalculationConfig;
    customerSnapshot: BonusCustomerSnapshotInput;
    collectionsSnapshot: {
        collections?: BonusCollectionInput[];
    };
    storedCalculatedAmount: number;
    storedIsEligible: boolean;
    storedSnapshotHash: string;
}): {
    reproduced: BonusCalculationOutput;
    matchesStoredAmount: boolean;
    matchesStoredEligibility: boolean;
    matchesSnapshotHash: boolean;
};
//# sourceMappingURL=BonusCalculationEngine.d.ts.map