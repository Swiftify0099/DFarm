import { RateChart } from '../entities/RateChart.js';
import { roundHalfUp, type AuthoritativeCalculationRule, type AuthoritativeGlobalPolicyInput, type PricingAxesMode } from '@dfarm/shared-types';
export { roundHalfUp };
export interface PricingCalculationSnapshot {
    rateChartId: string;
    rateChartVersion: number;
    rateChartVersionId: string;
    axesMode: PricingAxesMode;
    calculationRule: AuthoritativeCalculationRule;
    globalRatePolicyId?: string;
    globalRatePolicyVersionId?: string;
    globalRatePolicyType?: string;
    fatSnfPolicyId?: string;
    fatSnfPolicyVersionId?: string;
    rawFat: number;
    rawSnf: number | null;
    rawDegree?: number | null;
    weightLiters: number;
    baseRatePerLiter: number;
    qualityDeductionApplied: number;
    /**
     * Authorized Dairy / Federation Procurement Price Floor.
     * Note: The Government of India does not regulate milk procurement prices and does not
     * administer a statutory MSP for milk (confirmed via DAHD PIB release 2287066, 21 July 2026).
     */
    procurementFloorApplied: boolean;
    procurementFloorRate?: number;
    /** Backward-compatible aliases for legacy consumers */
    statutoryMinimumApplied: boolean;
    statutoryFloorRate?: number;
    finalRatePerLiter: number;
    totalAmount: number;
    roundingMethod: string;
    roundingMode: string;
    calculatedAt: string;
}
export declare class FinancialPolicyResolutionService {
    /**
     * Resolves the active PUBLISHED global rate policy version effective on the given business date
     * (or pinned to a specific historical versionId when validating offline sync).
     */
    resolveEffectiveGlobalRatePolicy(businessDate: string, milkCategory: 'COW' | 'BUFFALO', pinnedVersionId?: string | null): Promise<{
        policyId?: string;
        versionId?: string;
        policyType?: string;
        procurementFloorRate?: number;
        statutoryFloorRate?: number;
    } | null>;
    /**
     * Resolves the active PUBLISHED global FAT/SNF adjustment policy version effective on the date
     * (or pinned to a specific historical versionId).
     */
    resolveEffectiveGlobalFatSnfPolicy(businessDate: string, milkCategory: 'COW' | 'BUFFALO', pinnedVersionId?: string | null): Promise<{
        policyId?: string;
        versionId?: string;
        roundingPolicy: 'NEAREST_TWO_DECIMALS' | 'ROUND_DOWN' | 'ROUND_UP';
        fatAdjustmentRules: Array<{
            minFat: number;
            maxFat: number;
            deductionPerPoint: number;
            description?: string;
        }>;
        snfAdjustmentRules: Array<{
            minSnf: number;
            maxSnf: number;
            deductionPerPoint: number;
            description?: string;
        }>;
    } | null>;
    resolveCombinedGlobalPolicy(params: {
        businessDate: string;
        milkCategory: 'COW' | 'BUFFALO';
        pinnedRatePolicyVersionId?: string | null;
        pinnedFatSnfPolicyVersionId?: string | null;
    }): Promise<AuthoritativeGlobalPolicyInput | null>;
    /**
     * Deterministic Authoritative Calculation Engine.
     * Delegates to shared `calculateAuthoritativeMilkPrice` so Online, Offline, Sync,
     * and Preview share identical mathematical precision and rules.
     */
    calculateAuthoritativePrice(params: {
        rateChart: RateChart;
        milkCategory: 'COW' | 'BUFFALO';
        weightLiters: number;
        fatPercentage: number;
        snfPercentage?: number | null;
        degreeValue?: number | null;
        /** @deprecated Ignored; category rate chart owns pricing axes. */
        axesModeOverride?: PricingAxesMode;
        businessDate: string;
        pinnedGlobalPolicy?: AuthoritativeGlobalPolicyInput | null;
    }): Promise<{
        ratePerLiter: number;
        totalAmount: number;
        snapshot: PricingCalculationSnapshot;
    }>;
}
export declare const financialPolicyResolutionService: FinancialPolicyResolutionService;
//# sourceMappingURL=FinancialPolicyResolutionService.d.ts.map