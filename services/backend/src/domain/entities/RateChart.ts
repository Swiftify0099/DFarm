import { DomainError } from '../errors/index.js';
import {
  calculateAuthoritativeMilkPrice,
  type AuthoritativeCalculationRule,
  type PricingAxesMode,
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

  public get axesMode(): PricingAxesMode {
    return this.props.axesMode || 'FAT_SNF';
  }

  public toAuthoritativeChartInput() {
    return {
      chartId: this.props.id,
      versionId: this.props.versionId,
      versionNumber: this.props.version,
      milkCategory: this.props.milkCategory,
      pricingType: this.props.pricingType,
      axesMode: this.props.axesMode || 'FAT_SNF',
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
    axesModeOverride?: PricingAxesMode
  ): { ratePerLiter: number; rule: AuthoritativeCalculationRule } {
    const result = calculateAuthoritativeMilkPrice({
      chart: this.toAuthoritativeChartInput(),
      milkCategory: this.props.milkCategory,
      weightLiters: 1,
      fatPercentage: fat,
      snfPercentage: snf,
      degreeValue: degree,
      axesModeOverride,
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
