import { superAdminRepo } from '../../infrastructure/repositories/PostgresSuperAdminRepository.js';
import { RateChart } from '../entities/RateChart.js';
import { DomainError } from '../errors/index.js';
import {
  roundHalfUp,
  calculateAuthoritativeMilkPrice,
  type AuthoritativeCalculationRule,
  type AuthoritativeGlobalPolicyInput,
  type PricingAxesMode,
} from '@dfarm/shared-types';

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

export class FinancialPolicyResolutionService {
  /**
   * Resolves the active PUBLISHED global rate policy version effective on the given business date
   * (or pinned to a specific historical versionId when validating offline sync).
   */
  public async resolveEffectiveGlobalRatePolicy(
    businessDate: string,
    milkCategory: 'COW' | 'BUFFALO',
    pinnedVersionId?: string | null
  ): Promise<{
    policyId?: string;
    versionId?: string;
    policyType?: string;
    procurementFloorRate?: number;
    statutoryFloorRate?: number;
  } | null> {
    try {
      const policies = await superAdminRepo.listGlobalRatePolicies();
      const targetDate = new Date(businessDate).getTime();

      for (const policy of policies) {
        if (!pinnedVersionId && !policy.isActive) continue;

        for (const v of policy.versions || []) {
          if (pinnedVersionId) {
            if (v.id !== pinnedVersionId) continue;
          } else {
            if (v.status !== 'PUBLISHED') continue;
            const fromTime = new Date(v.effectiveFrom).getTime();
            const toTime = v.effectiveTo ? new Date(v.effectiveTo).getTime() : Infinity;
            if (!(targetDate >= fromTime && targetDate <= toTime)) continue;
          }

          let floorRate: number | undefined;
          if (v.parameters) {
            if (milkCategory === 'COW') {
              floorRate = v.parameters.floorPriceCow ?? v.parameters.minimumPricePerLiter ?? v.parameters.mspPrice;
            } else {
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
    } catch {
      // Fallback: If control plane is unreachable in isolated double, proceed gracefully
    }
    return null;
  }

  /**
   * Resolves the active PUBLISHED global FAT/SNF adjustment policy version effective on the date
   * (or pinned to a specific historical versionId).
   */
  public async resolveEffectiveGlobalFatSnfPolicy(
    businessDate: string,
    milkCategory: 'COW' | 'BUFFALO',
    pinnedVersionId?: string | null
  ): Promise<{
    policyId?: string;
    versionId?: string;
    roundingPolicy: 'NEAREST_TWO_DECIMALS' | 'ROUND_DOWN' | 'ROUND_UP';
    fatAdjustmentRules: Array<{ minFat: number; maxFat: number; deductionPerPoint: number; description?: string }>;
    snfAdjustmentRules: Array<{ minSnf: number; maxSnf: number; deductionPerPoint: number; description?: string }>;
  } | null> {
    try {
      const policies = await superAdminRepo.listGlobalFatSnfPolicies();
      const targetDate = new Date(businessDate).getTime();

      for (const policy of policies) {
        if (!pinnedVersionId && !policy.isActive) continue;

        for (const v of policy.versions || []) {
          if (pinnedVersionId) {
            if (v.id !== pinnedVersionId) continue;
          } else {
            if (v.status !== 'PUBLISHED') continue;
            const fromTime = new Date(v.effectiveFrom).getTime();
            const toTime = v.effectiveTo ? new Date(v.effectiveTo).getTime() : Infinity;
            if (!(targetDate >= fromTime && targetDate <= toTime)) continue;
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
    } catch {}
    return null;
  }

  public async resolveCombinedGlobalPolicy(params: {
    businessDate: string;
    milkCategory: 'COW' | 'BUFFALO';
    pinnedRatePolicyVersionId?: string | null;
    pinnedFatSnfPolicyVersionId?: string | null;
  }): Promise<AuthoritativeGlobalPolicyInput | null> {
    const [ratePolicy, fatSnfPolicy] = await Promise.all([
      this.resolveEffectiveGlobalRatePolicy(params.businessDate, params.milkCategory, params.pinnedRatePolicyVersionId),
      this.resolveEffectiveGlobalFatSnfPolicy(params.businessDate, params.milkCategory, params.pinnedFatSnfPolicyVersionId),
    ]);

    if (!ratePolicy && !fatSnfPolicy) return null;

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
  public async calculateAuthoritativePrice(params: {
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
  }> {
    const { rateChart, milkCategory, weightLiters, fatPercentage, snfPercentage, degreeValue, businessDate } = params;

    const globalPolicy =
      params.pinnedGlobalPolicy !== undefined
        ? params.pinnedGlobalPolicy
        : await this.resolveCombinedGlobalPolicy({ businessDate, milkCategory });

    const result = calculateAuthoritativeMilkPrice({
      chart: rateChart.toAuthoritativeChartInput(),
      milkCategory,
      weightLiters,
      fatPercentage,
      snfPercentage,
      degreeValue,
      globalPolicy,
    });

    if (!result.isValid) {
      const status = result.errorCode === 'RATE_CELL_NOT_FOUND' ? 404 : 422;
      throw new DomainError(
        result.errorMessage || 'Rate calculation failed',
        result.errorCode || 'RATE_CALCULATION_FAILED',
        status
      );
    }

    const snapshot: PricingCalculationSnapshot = {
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
