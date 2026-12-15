import crypto from 'node:crypto';
import { multiplyDecimalHalfUp, roundHalfUp } from '@dfarm/shared-types';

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

const MIN_VALID_FAT = 1.0;
const MAX_VALID_FAT = 18.0;
const MIN_VALID_SNF = 4.0;
const MAX_VALID_SNF = 16.0;
const MAX_SINGLE_COLLECTION_LITERS = 50000;

function isValidNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function stableJsonStringify(obj: any): string {
  if (obj === null || typeof obj !== 'object') {
    return JSON.stringify(obj);
  }
  if (Array.isArray(obj)) {
    return `[${obj.map(stableJsonStringify).join(',')}]`;
  }
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJsonStringify(obj[k])}`).join(',')}}`;
}

export function computeBonusSnapshotHash(payload: {
  schemeConfig: BonusSchemeCalculationConfig;
  customer: BonusCustomerSnapshotInput;
  collectionsSnapshot: Record<string, any>;
  formulaBreakdown: Record<string, any>;
}): string {
  return crypto.createHash('sha256').update(stableJsonStringify(payload)).digest('hex');
}

/**
 * Resolves the most specific active rule for a customer's center and milk category.
 * Precedence:
 *   1. Matching centerId + matching milkCategory
 *   2. Matching centerId + 'ALL'
 *   3. Global (centerId null) + matching milkCategory
 *   4. Global (centerId null) + 'ALL'
 */
function resolveMatchingRule(
  rules: readonly BonusEligibilityRuleConfig[] | undefined,
  centerId: string | null,
  category: 'ALL' | 'COW' | 'BUFFALO'
): BonusEligibilityRuleConfig | null {
  if (!rules || rules.length === 0) return null;
  const active = rules.filter((r) => r.isActive !== false);
  const candidates = [
    active.find((r) => r.centerId && r.centerId === centerId && r.milkCategory === category),
    active.find((r) => r.centerId && r.centerId === centerId && r.milkCategory === 'ALL'),
    active.find((r) => !r.centerId && r.milkCategory === category),
    active.find((r) => !r.centerId && r.milkCategory === 'ALL'),
  ];
  return candidates.find(Boolean) || null;
}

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
export function calculateFarmerBonusAllocation(params: {
  schemeConfig: BonusSchemeCalculationConfig;
  customer: BonusCustomerSnapshotInput;
  collections: readonly BonusCollectionInput[];
}): BonusCalculationOutput {
  const { schemeConfig: cfg, customer, collections } = params;
  const effectiveCenterId = cfg.centerId || customer.centerId || null;

  // Filter collections strictly to valid date range, non-reversed, configured center, and milk category filter
  const scopedCollections = collections.filter((c) => {
    const status = String(c.transactionStatus || 'COMPLETED').trim().toUpperCase();
    if (status === 'REVERSED' || status === 'CANCELLED') return false;
    if (c.businessDate < cfg.startDate || c.businessDate > cfg.endDate) return false;
    if (cfg.centerId && c.centerId !== cfg.centerId) return false;
    if (cfg.milkCategoryFilter !== 'ALL' && c.milkCategory !== cfg.milkCategoryFilter) return false;
    return true;
  });

  const activeDaysSet = new Set<string>();
  const collectionIds: string[] = [];
  const rateChartVersionIds = new Set<string>();
  const measurementConfigVersions = new Set<number>();

  let totalLitersRaw = 0;
  let cowLitersRaw = 0;
  let buffaloLitersRaw = 0;
  let eligibleMilkAmountRaw = 0;
  let validCollectionCount = 0;

  let missingFatCount = 0;
  let missingSnfCount = 0;
  let invalidMeasurementCount = 0;

  let fatWeightedSum = 0;
  let fatWeightDenom = 0;
  let snfWeightedSum = 0;
  let snfWeightDenom = 0;

  let cowFatWeightedSum = 0;
  let cowFatDenom = 0;
  let buffFatWeightedSum = 0;
  let buffFatDenom = 0;
  let cowSnfWeightedSum = 0;
  let cowSnfDenom = 0;
  let buffSnfWeightedSum = 0;
  let buffSnfDenom = 0;

  for (const c of scopedCollections) {
    collectionIds.push(c.id);
    if (c.rateChartVersionId) rateChartVersionIds.add(c.rateChartVersionId);
    if (c.measurementConfigVersion != null) measurementConfigVersions.add(c.measurementConfigVersion);

    const w = c.netWeight;
    const amt = c.totalAmount ?? 0;

    if (!isValidNumber(w) || w <= 0 || w > MAX_SINGLE_COLLECTION_LITERS || !isValidNumber(amt) || amt < 0) {
      invalidMeasurementCount += 1;
      continue;
    }

    let rowHasInvalidQuality = false;
    if (c.fatPercentage === null || c.fatPercentage === undefined) {
      missingFatCount += 1;
    } else if (!isValidNumber(c.fatPercentage) || c.fatPercentage < MIN_VALID_FAT || c.fatPercentage > MAX_VALID_FAT) {
      invalidMeasurementCount += 1;
      rowHasInvalidQuality = true;
    } else {
      fatWeightedSum += w * c.fatPercentage;
      fatWeightDenom += w;
      if (c.milkCategory === 'COW') {
        cowFatWeightedSum += w * c.fatPercentage;
        cowFatDenom += w;
      } else {
        buffFatWeightedSum += w * c.fatPercentage;
        buffFatDenom += w;
      }
    }

    if (c.snfPercentage === null || c.snfPercentage === undefined) {
      missingSnfCount += 1;
    } else if (!isValidNumber(c.snfPercentage) || c.snfPercentage < MIN_VALID_SNF || c.snfPercentage > MAX_VALID_SNF) {
      invalidMeasurementCount += 1;
      rowHasInvalidQuality = true;
    } else {
      snfWeightedSum += w * c.snfPercentage;
      snfWeightDenom += w;
      if (c.milkCategory === 'COW') {
        cowSnfWeightedSum += w * c.snfPercentage;
        cowSnfDenom += w;
      } else {
        buffSnfWeightedSum += w * c.snfPercentage;
        buffSnfDenom += w;
      }
    }

    if (!rowHasInvalidQuality) {
      validCollectionCount += 1;
      totalLitersRaw += w;
      if (c.milkCategory === 'COW') cowLitersRaw += w;
      if (c.milkCategory === 'BUFFALO') buffaloLitersRaw += w;
      eligibleMilkAmountRaw += amt;
      activeDaysSet.add(c.businessDate);
    }
  }

  const totalLiters = roundHalfUp(totalLitersRaw, 3);
  const cowLiters = roundHalfUp(cowLitersRaw, 3);
  const buffaloLiters = roundHalfUp(buffaloLitersRaw, 3);
  const eligibleMilkAmount = roundHalfUp(eligibleMilkAmountRaw, 2);
  const activeDays = activeDaysSet.size;

  const avgFat = fatWeightDenom > 0 ? roundHalfUp(fatWeightedSum / fatWeightDenom, 2) : null;
  const avgSnf = snfWeightDenom > 0 ? roundHalfUp(snfWeightedSum / snfWeightDenom, 2) : null;
  const cowAvgFat = cowFatDenom > 0 ? roundHalfUp(cowFatWeightedSum / cowFatDenom, 2) : null;
  const buffaloAvgFat = buffFatDenom > 0 ? roundHalfUp(buffFatWeightedSum / buffFatDenom, 2) : null;
  const cowAvgSnf = cowSnfDenom > 0 ? roundHalfUp(cowSnfWeightedSum / cowSnfDenom, 2) : null;
  const buffaloAvgSnf = buffSnfDenom > 0 ? roundHalfUp(buffSnfWeightedSum / buffSnfDenom, 2) : null;

  // Resolve effective rule overrides (center-specific / category-specific)
  const globalOrCenterRule = resolveMatchingRule(cfg.eligibilityRules, effectiveCenterId, cfg.milkCategoryFilter);
  const cowRule = resolveMatchingRule(cfg.eligibilityRules, effectiveCenterId, 'COW');
  const buffaloRule = resolveMatchingRule(cfg.eligibilityRules, effectiveCenterId, 'BUFFALO');

  const minLiters = globalOrCenterRule?.minCollectionLiters ?? cfg.minCollectionLiters ?? 0;
  const minDays = globalOrCenterRule?.minActiveDays ?? cfg.minActiveDays ?? 0;
  const minCollections = globalOrCenterRule?.minCollectionCount ?? cfg.minCollectionCount ?? 0;

  const fixedAmt = globalOrCenterRule?.fixedAmount ?? cfg.fixedAmountPerFarmer ?? 0;
  const baseRatePerL = globalOrCenterRule?.ratePerLiter ?? cfg.ratePerLiter ?? 0;
  const baseQualRatePerL = globalOrCenterRule?.qualityBonusPerLiter ?? cfg.qualityBonusPerLiter ?? 0;
  const bonusPct = globalOrCenterRule?.bonusPercentage ?? cfg.bonusPercentage ?? 0;

  const minFat = globalOrCenterRule?.minAvgFat ?? cfg.minAvgFat ?? null;
  const minSnf = globalOrCenterRule?.minAvgSnf ?? cfg.minAvgSnf ?? null;

  const cowRate = cfg.cowRatePerLiter ?? cowRule?.ratePerLiter ?? baseRatePerL;
  const buffRate = cfg.buffaloRatePerLiter ?? buffaloRule?.ratePerLiter ?? baseRatePerL;
  const cowQualRate = cfg.cowQualityBonusPerLiter ?? cowRule?.qualityBonusPerLiter ?? baseQualRatePerL;
  const buffQualRate = cfg.buffaloQualityBonusPerLiter ?? buffaloRule?.qualityBonusPerLiter ?? baseQualRatePerL;

  const cowMinFat = cfg.cowMinAvgFat ?? cowRule?.minAvgFat ?? minFat;
  const buffMinFat = cfg.buffaloMinAvgFat ?? buffaloRule?.minAvgFat ?? minFat;
  const cowMinSnf = cfg.cowMinAvgSnf ?? cowRule?.minAvgSnf ?? minSnf;
  const buffMinSnf = cfg.buffaloMinAvgSnf ?? buffaloRule?.minAvgSnf ?? minSnf;

  const usesCowCategoryOverrides =
    cfg.cowRatePerLiter != null ||
    cfg.cowQualityBonusPerLiter != null ||
    cfg.cowMinAvgFat != null ||
    cfg.cowMinAvgSnf != null ||
    Boolean(cowRule && cowRule.milkCategory === 'COW');
  const usesBuffaloCategoryOverrides =
    cfg.buffaloRatePerLiter != null ||
    cfg.buffaloQualityBonusPerLiter != null ||
    cfg.buffaloMinAvgFat != null ||
    cfg.buffaloMinAvgSnf != null ||
    Boolean(buffaloRule && buffaloRule.milkCategory === 'BUFFALO');
  const useCategorySplit =
    cfg.milkCategoryFilter === 'ALL' && (usesCowCategoryOverrides || usesBuffaloCategoryOverrides);

  const qualityGateMode =
    cfg.qualityGateMode || (cfg.calculationModel === 'QUALITY_BASED' ? 'FULL_SCHEME_GATE' : 'COMPONENT_ONLY');

  const requiresFat =
    cfg.calculationModel === 'QUALITY_BASED' ||
    minFat != null ||
    cowMinFat != null ||
    buffMinFat != null ||
    cfg.missingMeasurementPolicy === 'REQUIRE_ALL_MEASUREMENTS';

  const requiresSnf =
    minSnf != null ||
    cowMinSnf != null ||
    buffMinSnf != null ||
    cfg.missingMeasurementPolicy === 'REQUIRE_ALL_MEASUREMENTS';

  const reasons: string[] = [];
  let isEligible = true;

  if (customer.isDeleted || String(customer.status || '').toUpperCase() !== 'ACTIVE') {
    isEligible = false;
    reasons.push(`Farmer account status is ${customer.status || 'INACTIVE'}`);
  }

  if (cfg.centerId && customer.centerId && customer.centerId !== cfg.centerId && scopedCollections.length === 0) {
    isEligible = false;
    reasons.push('Farmer is not assigned to the scheme target center');
  }

  if (invalidMeasurementCount > 0) {
    isEligible = false;
    reasons.push(`Invalid measurement data in ${invalidMeasurementCount} collection(s)`);
  }

  if (validCollectionCount === 0 || totalLiters <= 0) {
    isEligible = false;
    reasons.push('No qualifying milk collections in bonus period');
  }

  if (requiresFat && missingFatCount > 0) {
    isEligible = false;
    reasons.push(`Missing FAT measurement in ${missingFatCount} collection(s) (silent substitution prohibited)`);
  }

  if (requiresSnf && missingSnfCount > 0) {
    isEligible = false;
    reasons.push(`Missing SNF measurement in ${missingSnfCount} collection(s) (silent substitution prohibited)`);
  }

  if (totalLiters < minLiters) {
    isEligible = false;
    reasons.push(`Collected ${totalLiters.toFixed(3)} L < minimum ${Number(minLiters).toFixed(3)} L`);
  }

  if (activeDays < minDays) {
    isEligible = false;
    reasons.push(`Active days ${activeDays} < minimum ${minDays}`);
  }

  if (validCollectionCount < minCollections) {
    isEligible = false;
    reasons.push(`Collection count ${validCollectionCount} < minimum ${minCollections}`);
  }

  // Evaluate quality thresholds (never silently substituting missing values)
  const evaluateQualityForSlice = (
    sliceFat: number | null,
    sliceSnf: number | null,
    reqFat: number | null,
    reqSnf: number | null,
    label: string
  ): { passed: boolean; failReason?: string } => {
    if (reqFat != null) {
      if (sliceFat == null) {
        return { passed: false, failReason: `${label} FAT missing vs required ${reqFat.toFixed(2)}%` };
      }
      if (sliceFat < reqFat) {
        return { passed: false, failReason: `${label} Avg FAT ${sliceFat.toFixed(2)}% < required ${reqFat.toFixed(2)}%` };
      }
    }
    if (reqSnf != null) {
      if (sliceSnf == null) {
        return { passed: false, failReason: `${label} SNF missing vs required ${reqSnf.toFixed(2)}%` };
      }
      if (sliceSnf < reqSnf) {
        return { passed: false, failReason: `${label} Avg SNF ${sliceSnf.toFixed(2)}% < required ${reqSnf.toFixed(2)}%` };
      }
    }
    return { passed: true };
  };

  let fixedComponent = 0;
  let volumeComponent = 0;
  let qualityComponent = 0;
  let percentageComponent = 0;
  let qualityEvalNote = 'Not evaluated';

  if (isEligible) {
    if (cfg.calculationModel === 'FIXED_AMOUNT' || cfg.calculationModel === 'HYBRID') {
      fixedComponent = roundHalfUp(fixedAmt, 2);
    }

    if (cfg.calculationModel === 'PER_LITER' || cfg.calculationModel === 'HYBRID') {
      if (useCategorySplit) {
        const cowVol = cowLiters > 0 ? multiplyDecimalHalfUp(cowLiters, cowRate, 2) : 0;
        const buffVol = buffaloLiters > 0 ? multiplyDecimalHalfUp(buffaloLiters, buffRate, 2) : 0;
        volumeComponent = roundHalfUp(cowVol + buffVol, 2);
      } else {
        volumeComponent = multiplyDecimalHalfUp(totalLiters, baseRatePerL, 2);
      }
    }

    if (cfg.calculationModel === 'PER_LITER' && bonusPct > 0) {
      percentageComponent = multiplyDecimalHalfUp(eligibleMilkAmount, bonusPct / 100, 2);
    }

    if (cfg.calculationModel === 'QUALITY_BASED' || cfg.calculationModel === 'HYBRID') {
      if (useCategorySplit) {
        let sliceQualTotal = 0;
        const sliceNotes: string[] = [];
        let anySlicePassed = false;
        let allActiveSlicesPassed = true;

        if (cowLiters > 0) {
          const cowQ = evaluateQualityForSlice(cowAvgFat, cowAvgSnf, cowMinFat, cowMinSnf, 'Cow');
          if (cowQ.passed) {
            anySlicePassed = true;
            sliceQualTotal = roundHalfUp(sliceQualTotal + multiplyDecimalHalfUp(cowLiters, cowQualRate, 2), 2);
            sliceNotes.push('Cow quality met');
          } else {
            allActiveSlicesPassed = false;
            sliceNotes.push(cowQ.failReason || 'Cow quality not met');
          }
        }
        if (buffaloLiters > 0) {
          const buffQ = evaluateQualityForSlice(buffaloAvgFat, buffaloAvgSnf, buffMinFat, buffMinSnf, 'Buffalo');
          if (buffQ.passed) {
            anySlicePassed = true;
            sliceQualTotal = roundHalfUp(
              sliceQualTotal + multiplyDecimalHalfUp(buffaloLiters, buffQualRate, 2),
              2
            );
            sliceNotes.push('Buffalo quality met');
          } else {
            allActiveSlicesPassed = false;
            sliceNotes.push(buffQ.failReason || 'Buffalo quality not met');
          }
        }

        qualityComponent = sliceQualTotal;
        if (anySlicePassed && bonusPct > 0) {
          percentageComponent = multiplyDecimalHalfUp(eligibleMilkAmount, bonusPct / 100, 2);
        }
        qualityEvalNote = sliceNotes.join('; ');

        if (!anySlicePassed && qualityGateMode === 'FULL_SCHEME_GATE') {
          isEligible = false;
          fixedComponent = 0;
          volumeComponent = 0;
          qualityComponent = 0;
          percentageComponent = 0;
          reasons.push(qualityEvalNote || 'Quality benchmark (FAT/SNF) not met');
        } else if (!allActiveSlicesPassed && qualityGateMode === 'FULL_SCHEME_GATE' && cfg.calculationModel === 'QUALITY_BASED') {
          if (!anySlicePassed) {
            isEligible = false;
            reasons.push(qualityEvalNote);
          }
        }
      } else {
        const qEval = evaluateQualityForSlice(avgFat, avgSnf, minFat, minSnf, 'Weighted');
        if (qEval.passed) {
          qualityComponent = multiplyDecimalHalfUp(totalLiters, baseQualRatePerL, 2);
          if (bonusPct > 0) {
            percentageComponent = multiplyDecimalHalfUp(eligibleMilkAmount, bonusPct / 100, 2);
          }
          qualityEvalNote = 'Quality benchmark satisfied';
        } else {
          qualityEvalNote = qEval.failReason || 'Quality benchmark (FAT/SNF) not met';
          if (qualityGateMode === 'FULL_SCHEME_GATE' || cfg.calculationModel === 'QUALITY_BASED') {
            isEligible = false;
            fixedComponent = 0;
            volumeComponent = 0;
            qualityComponent = 0;
            percentageComponent = 0;
            reasons.push(qualityEvalNote);
          }
        }
      }
    }
  }

  let calculatedAmount = isEligible
    ? roundHalfUp(fixedComponent + volumeComponent + qualityComponent + percentageComponent, 2)
    : 0;

  let capApplied = false;
  if (isEligible && cfg.maxBonusPerFarmer != null && cfg.maxBonusPerFarmer > 0 && calculatedAmount > cfg.maxBonusPerFarmer) {
    calculatedAmount = roundHalfUp(cfg.maxBonusPerFarmer, 2);
    capApplied = true;
  }

  if (isEligible && calculatedAmount <= 0) {
    isEligible = false;
    reasons.push('Calculated bonus is ₹0.00 under configured rates');
  }

  const qualityParts: string[] = [];
  if (avgFat != null) qualityParts.push(`FAT ${avgFat.toFixed(2)}%`);
  if (avgSnf != null) qualityParts.push(`SNF ${avgSnf.toFixed(2)}%`);
  if (missingFatCount > 0) qualityParts.push(`Missing FAT: ${missingFatCount}`);
  if (missingSnfCount > 0) qualityParts.push(`Missing SNF: ${missingSnfCount}`);
  const qualityBasis =
    qualityParts.length > 0 ? `${qualityParts.join(' | ')} (${validCollectionCount} pours)` : `No quality readings (${validCollectionCount} pours)`;

  const appliedRatePerLiter =
    cfg.calculationModel === 'FIXED_AMOUNT'
      ? 0
      : cfg.calculationModel === 'QUALITY_BASED'
        ? roundHalfUp(baseQualRatePerL, 2)
        : roundHalfUp(baseRatePerL + (qualityComponent > 0 ? baseQualRatePerL : 0), 2);
  const appliedPercentage = roundHalfUp(bonusPct, 2);
  const appliedFixedAmount = cfg.calculationModel === 'FIXED_AMOUNT' || cfg.calculationModel === 'HYBRID' ? roundHalfUp(fixedAmt, 2) : 0;

  const formulaParts: string[] = [];
  if (fixedComponent > 0) formulaParts.push(`Fixed ₹${fixedComponent.toFixed(2)}`);
  if (volumeComponent > 0) {
    formulaParts.push(
      useCategorySplit
        ? `Volume (Cow ${cowLiters.toFixed(2)}L×₹${cowRate.toFixed(2)} + Buffalo ${buffaloLiters.toFixed(2)}L×₹${buffRate.toFixed(2)}) = ₹${volumeComponent.toFixed(2)}`
        : `Volume (${totalLiters.toFixed(2)}L × ₹${baseRatePerL.toFixed(2)}) = ₹${volumeComponent.toFixed(2)}`
    );
  }
  if (qualityComponent > 0) {
    formulaParts.push(`Quality Bonus = ₹${qualityComponent.toFixed(2)}`);
  }
  if (percentageComponent > 0) {
    formulaParts.push(`Value % (${bonusPct.toFixed(2)}% of ₹${eligibleMilkAmount.toFixed(2)}) = ₹${percentageComponent.toFixed(2)}`);
  }
  if (capApplied) {
    formulaParts.push(`Capped at ₹${Number(cfg.maxBonusPerFarmer).toFixed(2)}`);
  }

  const formulaSummary = isEligible
    ? formulaParts.join(' + ') || `Calculated ₹${calculatedAmount.toFixed(2)}`
    : `Ineligible: ${reasons.join('; ')}`;

  const formulaBreakdown = {
    model: cfg.calculationModel,
    roundingMode: 'ROUND_HALF_UP',
    useCategorySplit,
    qualityGateMode,
    qualityEvalNote,
    capApplied,
    maxBonusPerFarmer: cfg.maxBonusPerFarmer ?? null,
    thresholds: {
      minCollectionLiters: minLiters,
      minActiveDays: minDays,
      minCollectionCount: minCollections,
      minAvgFat: minFat,
      minAvgSnf: minSnf,
      cowMinAvgFat: cowMinFat,
      buffaloMinAvgFat: buffMinFat,
      cowMinAvgSnf: cowMinSnf,
      buffaloMinAvgSnf: buffMinSnf,
    },
    ratesApplied: {
      fixedAmount: appliedFixedAmount,
      ratePerLiter: baseRatePerL,
      qualityBonusPerLiter: baseQualRatePerL,
      bonusPercentage: appliedPercentage,
      cowRatePerLiter: cowRate,
      buffaloRatePerLiter: buffRate,
      cowQualityBonusPerLiter: cowQualRate,
      buffaloQualityBonusPerLiter: buffQualRate,
    },
    components: {
      fixedComponent,
      volumeComponent,
      qualityComponent,
      percentageComponent,
      calculatedAmount,
    },
  };

  const collectionsSnapshot = {
    collectionIds,
    totalCount: scopedCollections.length,
    validCollectionCount,
    activeDays,
    totalLiters,
    cowLiters,
    buffaloLiters,
    eligibleMilkAmount,
    avgFat,
    avgSnf,
    cowAvgFat,
    buffaloAvgFat,
    cowAvgSnf,
    buffaloAvgSnf,
    missingFatCount,
    missingSnfCount,
    invalidMeasurementCount,
    rateChartVersionIds: Array.from(rateChartVersionIds).sort(),
    measurementConfigVersions: Array.from(measurementConfigVersions).sort(),
    collections: scopedCollections.map((c) => ({
      id: c.id,
      centerId: c.centerId,
      businessDate: c.businessDate,
      milkCategory: c.milkCategory,
      netWeight: c.netWeight,
      fatPercentage: c.fatPercentage,
      snfPercentage: c.snfPercentage,
      totalAmount: c.totalAmount,
      rateChartVersionId: c.rateChartVersionId ?? null,
      measurementConfigVersion: c.measurementConfigVersion ?? null,
      transactionStatus: c.transactionStatus ?? 'COMPLETED',
    })),
  };

  const snapshotHash = computeBonusSnapshotHash({
    schemeConfig: cfg,
    customer,
    collectionsSnapshot,
    formulaBreakdown,
  });

  return {
    customerId: customer.customerId,
    centerId: effectiveCenterId,
    eligibleQuantityLiters: totalLiters,
    cowLiters,
    buffaloLiters,
    eligibleDays: activeDays,
    collectionCount: validCollectionCount,
    eligibleMilkAmount,
    avgFat,
    avgSnf,
    cowAvgFat,
    buffaloAvgFat,
    cowAvgSnf,
    buffaloAvgSnf,
    missingFatCount,
    missingSnfCount,
    invalidMeasurementCount,
    qualityBasis,
    appliedRatePerLiter,
    appliedPercentage,
    appliedFixedAmount,
    fixedComponent,
    volumeComponent,
    qualityComponent,
    percentageComponent,
    calculatedAmount,
    isEligible,
    exclusionReason: reasons.length > 0 ? reasons.join('; ') : null,
    formulaSummary,
    formulaBreakdown,
    collectionsSnapshot,
    snapshotHash,
  };
}

/**
 * Reproduces an allocation calculation strictly from stored historical snapshots
 * without reading mutable current customer profile or rate-chart tables.
 */
export function reproduceCalculationFromSnapshot(snapshot: {
  schemeConfigSnapshot: BonusSchemeCalculationConfig;
  customerSnapshot: BonusCustomerSnapshotInput;
  collectionsSnapshot: { collections?: BonusCollectionInput[] };
  storedCalculatedAmount: number;
  storedIsEligible: boolean;
  storedSnapshotHash: string;
}): {
  reproduced: BonusCalculationOutput;
  matchesStoredAmount: boolean;
  matchesStoredEligibility: boolean;
  matchesSnapshotHash: boolean;
} {
  const collections = Array.isArray(snapshot.collectionsSnapshot?.collections)
    ? snapshot.collectionsSnapshot.collections
    : [];
  const reproduced = calculateFarmerBonusAllocation({
    schemeConfig: snapshot.schemeConfigSnapshot,
    customer: snapshot.customerSnapshot,
    collections,
  });

  return {
    reproduced,
    matchesStoredAmount:
      Math.abs(reproduced.calculatedAmount - Number(snapshot.storedCalculatedAmount || 0)) < 0.005,
    matchesStoredEligibility: reproduced.isEligible === Boolean(snapshot.storedIsEligible),
    matchesSnapshotHash: reproduced.snapshotHash === snapshot.storedSnapshotHash,
  };
}
