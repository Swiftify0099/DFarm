import { DomainError } from '../errors/index.js';
import {
  calculateAuthoritativeMilkPrice,
  resolveRateChartAxesMode,
  type AuthoritativeCalculationRule,
  type PricingAxesMode,
  type RateChartAxesResolutionResult,
} from '@dfarm/shared-types';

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

export class RateChart {
  private props: RateChartProps;

  constructor(props: RateChartProps) {
    this.props = {
      ...props,
      cells: props.cells || [],
    };
  }

  public get id(): string {
    return this.props.id;
  }

  public get version(): number {
    return this.props.version;
  }

  public get versionId(): string {
    return this.props.versionId;
  }

  public get milkCategory(): 'COW' | 'BUFFALO' {
    return this.props.milkCategory;
  }

  public get pricingType(): 'GRID' | 'TWO_AXIS_FORMULA' | 'TOTAL_SOLIDS_FORMULA' | 'FORMULA' {
    return this.props.pricingType;
  }

  public get centerId(): string | null {
    return this.props.centerId ?? null;
  }

  public get centerScope(): 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC' {
    if (this.props.centerScope === 'CENTER_SPECIFIC') return 'CENTER_SPECIFIC';
    if (this.props.centerScope === 'ORGANIZATION_WIDE') return 'ORGANIZATION_WIDE';
    return this.props.centerId ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE';
  }

  public get axesMode(): PricingAxesMode | undefined {
    const res = this.resolveAxesMode();
    return res.axesMode ?? undefined;
  }

  public resolveAxesMode(): RateChartAxesResolutionResult {
    return resolveRateChartAxesMode({
      chartId: this.props.id,
      versionId: this.props.versionId,
      versionNumber: this.props.version,
      milkCategory: this.props.milkCategory,
      axesMode: this.props.axesMode,
      pricingType: this.props.pricingType,
      baseFat: this.props.baseFat,
      fatFactor: this.props.fatFactor,
      baseSnf: this.props.baseSnf,
      snfFactor: this.props.snfFactor,
      baseDegree: this.props.baseDegree,
      degreeFactor: this.props.degreeFactor,
      cells: (this.props.cells || []).map((c) => ({
        fat: c.fat,
        snf: c.snf ?? null,
        degree: c.degree ?? null,
      })),
    });
  }

  public requireResolvedAxesMode(): PricingAxesMode {
    const res = this.resolveAxesMode();
    if (!res.isResolved || !res.axesMode) {
      throw new DomainError(
        res.errorMessage || `Rate chart v${this.props.version} is missing configured pricing axes.`,
        res.errorCode || 'LEGACY_RATE_CHART_AXES_UNCONFIGURED',
        422,
        {
          rateChartId: this.props.id,
          rateChartVersionId: this.props.versionId,
          rateChartVersion: this.props.version,
          milkCategory: this.props.milkCategory,
          centerId: this.props.centerId ?? null,
          scope: this.props.centerScope || (this.props.centerId ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE'),
        }
      );
    }
    return res.axesMode;
  }

  public toAuthoritativeChartInput() {
    return {
      chartId: this.props.id,
      versionId: this.props.versionId,
      versionNumber: this.props.version,
      milkCategory: this.props.milkCategory,
      pricingType: this.props.pricingType,
      axesMode: this.props.axesMode,
      effectiveFrom: this.props.effectiveFrom,
      baseRate: this.props.baseRatePerLiter,
      baseFat: this.props.baseFat,
      baseSnf: this.props.baseSnf,
      baseDegree: this.props.baseDegree,
      fatFactor: this.props.fatFactor,
      snfFactor: this.props.snfFactor,
      degreeFactor: this.props.degreeFactor,
      fatMin: this.props.fatMin,
      fatMax: this.props.fatMax,
      snfMin: this.props.snfMin,
      snfMax: this.props.snfMax,
      degreeMin: this.props.degreeMin,
      degreeMax: this.props.degreeMax,
      cells: this.props.cells || [],
    };
  }

  public calculateRate(
    fat: number,
    snf?: number | null,
    degree?: number | null,
    _deprecatedAxesModeOverride?: PricingAxesMode
  ): { ratePerLiter: number; rule: AuthoritativeCalculationRule } {
    const result = calculateAuthoritativeMilkPrice({
      chart: this.toAuthoritativeChartInput(),
      milkCategory: this.props.milkCategory,
      weightLiters: 1,
      fatPercentage: fat,
      snfPercentage: snf,
      degreeValue: degree,
    });

    if (!result.isValid) {
      const status = result.errorCode === 'RATE_CELL_NOT_FOUND' ? 404 : 422;
      throw new DomainError(
        result.errorMessage || 'Rate calculation failed',
        result.errorCode || 'RATE_CALCULATION_FAILED',
        status
      );
    }

    return {
      ratePerLiter: result.ratePerLiter,
      rule: result.calculationRule,
    };
  }
}
