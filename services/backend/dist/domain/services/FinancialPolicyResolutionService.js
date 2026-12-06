import { superAdminRepo } from '../../infrastructure/repositories/PostgresSuperAdminRepository.js';
import { DomainError } from '../errors/index.js';
import { roundHalfUp, calculateAuthoritativeMilkPrice, } from '@dfarm/shared-types';
export { roundHalfUp };
export class FinancialPolicyResolutionService {
    /**
     * Resolves the active PUBLISHED global rate policy version effective on the given business date
     * (or pinned to a specific historical versionId when validating offline sync).
     */
    async resolveEffectiveGlobalRatePolicy(businessDate, milkCategory, pinnedVersionId) {
        try {
            const policies = await superAdminRepo.listGlobalRatePolicies();
            const targetDate = new Date(businessDate).getTime();
            for (const policy of policies) {
                if (!pinnedVersionId && !policy.isActive)
                    continue;
                for (const v of policy.versions || []) {
                    if (pinnedVersionId) {
                        if (v.id !== pinnedVersionId)
                            continue;
                    }
                    else {
                        if (v.status !== 'PUBLISHED')
                            continue;
                        const fromTime = new Date(v.effectiveFrom).getTime();
                        const toTime = v.effectiveTo ? new Date(v.effectiveTo).getTime() : Infinity;
                        if (!(targetDate >= fromTime && targetDate <= toTime))
                            continue;
                    }
                    let floorRate;
                    if (v.parameters) {
                        if (milkCategory === 'COW') {
                            floorRate = v.parameters.floorPriceCow ?? v.parameters.minimumPricePerLiter ?? v.parameters.mspPrice;
                        }
                        else {
                            floorRate = v.parameters.floorPriceBuffalo ?? v.parameters.minimumPricePerLiter ?? v.parameters.mspPrice;
                        }
                    }
                    const numFloor = floorRate ? Number(floorRate) : undefined;
                    return {
                        policyId: policy.id,
                        versionId: v.id,
                        policyType: policy.policyType,
                        procurementFloorRate: numFloor,
                        statutoryFloorRate: numFloor,
                    };
                }
            }
        }
        catch {
            // Fallback: If control plane is unreachable in isolated double, proceed gracefully
        }
        return null;
    }
    /**
     * Resolves the active PUBLISHED global FAT/SNF adjustment policy version effective on the date
     * (or pinned to a specific historical versionId).
     */
    async resolveEffectiveGlobalFatSnfPolicy(businessDate, milkCategory, pinnedVersionId) {
        try {
            const policies = await superAdminRepo.listGlobalFatSnfPolicies();
            const targetDate = new Date(businessDate).getTime();
            for (const policy of policies) {
                if (!pinnedVersionId && !policy.isActive)
                    continue;
                for (const v of policy.versions || []) {
                    if (pinnedVersionId) {
                        if (v.id !== pinnedVersionId)
                            continue;
                    }
                    else {
                        if (v.status !== 'PUBLISHED')
                            continue;
                        const fromTime = new Date(v.effectiveFrom).getTime();
                        const toTime = v.effectiveTo ? new Date(v.effectiveTo).getTime() : Infinity;
                        if (!(targetDate >= fromTime && targetDate <= toTime))
                            continue;
                    }
                    if (v.milkCategory === 'BOTH' || v.milkCategory === milkCategory) {
                        return {
                            policyId: policy.id,
                            versionId: v.id,
                            roundingPolicy: v.roundingPolicy || 'NEAREST_TWO_DECIMALS',
                            fatAdjustmentRules: v.fatAdjustmentRules || [],
                            snfAdjustmentRules: v.snfAdjustmentRules || [],
                        };
                    }
                }
            }
        }
        catch { }
        return null;
    }
    async resolveCombinedGlobalPolicy(params) {
        const [ratePolicy, fatSnfPolicy] = await Promise.all([
            this.resolveEffectiveGlobalRatePolicy(params.businessDate, params.milkCategory, params.pinnedRatePolicyVersionId),
            this.resolveEffectiveGlobalFatSnfPolicy(params.businessDate, params.milkCategory, params.pinnedFatSnfPolicyVersionId),
        ]);
        if (!ratePolicy && !fatSnfPolicy)
            return null;
        return {
            globalRatePolicyId: ratePolicy?.policyId,
            globalRatePolicyVersionId: ratePolicy?.versionId,
            globalRatePolicyType: ratePolicy?.policyType,
            procurementFloorRate: ratePolicy?.procurementFloorRate ?? ratePolicy?.statutoryFloorRate,
            fatSnfPolicyId: fatSnfPolicy?.policyId,
            fatSnfPolicyVersionId: fatSnfPolicy?.versionId,
            roundingPolicy: fatSnfPolicy?.roundingPolicy || 'NEAREST_TWO_DECIMALS',
            fatAdjustmentRules: fatSnfPolicy?.fatAdjustmentRules || [],
            snfAdjustmentRules: fatSnfPolicy?.snfAdjustmentRules || [],
        };
    }
    /**
     * Deterministic Authoritative Calculation Engine.
     * Delegates to shared `calculateAuthoritativeMilkPrice` so Online, Offline, Sync,
     * and Preview share identical mathematical precision and rules.
     */
    async calculateAuthoritativePrice(params) {
        const { rateChart, milkCategory, weightLiters, fatPercentage, snfPercentage, degreeValue, businessDate } = params;
        const globalPolicy = params.pinnedGlobalPolicy !== undefined
            ? params.pinnedGlobalPolicy
            : await this.resolveCombinedGlobalPolicy({ businessDate, milkCategory });
        const result = calculateAuthoritativeMilkPrice({
            chart: rateChart.toAuthoritativeChartInput(),
            milkCategory,
            weightLiters,
            fatPercentage,
            snfPercentage,
            degreeValue,
            axesModeOverride: params.axesModeOverride,
            globalPolicy,
        });
        if (!result.isValid) {
            const status = result.errorCode === 'RATE_CELL_NOT_FOUND' ? 404 : 422;
            throw new DomainError(result.errorMessage || 'Rate calculation failed', result.errorCode || 'RATE_CALCULATION_FAILED', status);
        }
        const snapshot = {
            rateChartId: result.rateChartId,
            rateChartVersion: result.rateChartVersion,
            rateChartVersionId: result.rateChartVersionId,
            axesMode: result.axesMode,
            calculationRule: result.calculationRule,
            globalRatePolicyId: globalPolicy?.globalRatePolicyId,
            globalRatePolicyVersionId: globalPolicy?.globalRatePolicyVersionId,
            globalRatePolicyType: globalPolicy?.globalRatePolicyType,
            fatSnfPolicyId: globalPolicy?.fatSnfPolicyId,
            fatSnfPolicyVersionId: globalPolicy?.fatSnfPolicyVersionId,
            rawFat: result.fatPercentage ?? fatPercentage,
            rawSnf: result.snfPercentage,
            rawDegree: result.degreeValue,
            weightLiters: result.weightLiters,
            baseRatePerLiter: result.baseRatePerLiter,
            qualityDeductionApplied: result.qualityDeductionApplied,
            procurementFloorApplied: result.procurementFloorApplied,
            procurementFloorRate: result.procurementFloorRate,
            statutoryMinimumApplied: result.procurementFloorApplied,
            statutoryFloorRate: result.procurementFloorRate,
            finalRatePerLiter: result.ratePerLiter,
            totalAmount: result.totalAmount,
            roundingMethod: result.roundingMethod,
            roundingMode: result.roundingMode,
            calculatedAt: new Date().toISOString(),
        };
        return {
            ratePerLiter: result.ratePerLiter,
            totalAmount: result.totalAmount,
            snapshot,
        };
    }
}
export const financialPolicyResolutionService = new FinancialPolicyResolutionService();
//# sourceMappingURL=FinancialPolicyResolutionService.js.map