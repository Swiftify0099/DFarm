import { DomainError } from '../errors/index.js';
import { Money } from '../value-objects/index.js';

export interface RateMatrixCell {
  fat: number;
  snf: number;
  ratePerLiter: number;
}

export interface RateChartProps {
  id: string;
  organizationId: string;
  centerId?: string | null;
  name: string;
  milkCategory: 'COW' | 'BUFFALO';
  pricingType: 'GRID' | 'FORMULA';
  version: number;
  versionId: string;
  baseRatePerLiter: number;
  baseFat?: number;
  baseSnf?: number;
  fatFactor?: number;
  snfFactor?: number;
  cells?: RateMatrixCell[];
  isActive: boolean;
  effectiveFrom: string;
}

export class RateChart {
  private props: RateChartProps;

  constructor(props: RateChartProps) {
    this.props = {
      ...props,
      fatFactor: props.fatFactor,
      snfFactor: props.snfFactor,
      cells: props.cells || [],
    };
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

  public calculateRate(fat: number, snf: number): { ratePerLiter: number; totalForVolume: (volume: number) => number; rule: string } {
    const roundedFat = Math.round(fat * 10) / 10;
    const roundedSnf = Math.round(snf * 10) / 10;

    // 1. Check if exact cell exists in matrix
    const exactCell = this.props.cells?.find(
      (c) => Math.abs(c.fat - roundedFat) < 0.05 && Math.abs(c.snf - roundedSnf) < 0.05
    );

    if (exactCell) {
      const rate = exactCell.ratePerLiter;
      return {
        ratePerLiter: rate,
        rule: 'EXACT_GRID_CELL',
        totalForVolume: (vol: number) => new Money(vol * rate).value,
      };
    }

    // 2. Only evaluate two-axis formula when explicitly configured on the rate chart entity
    if (
      !Number.isFinite(this.props.baseRatePerLiter) ||
      this.props.baseRatePerLiter <= 0 ||
      this.props.fatFactor === undefined ||
      this.props.snfFactor === undefined ||
      !Number.isFinite(this.props.fatFactor) ||
      !Number.isFinite(this.props.snfFactor)
    ) {
      throw new DomainError(
        `No approved rate cell or configured formula exists on ${this.props.milkCategory} rate chart v${this.props.version} for Fat=${roundedFat}%, SNF=${roundedSnf}%.`,
        'RATE_CELL_NOT_FOUND',
        404
      );
    }

    const baseFat =
      this.props.baseFat !== undefined && Number.isFinite(this.props.baseFat)
        ? this.props.baseFat
        : (this.props.milkCategory === 'COW' ? 3.5 : 6.0);
    const baseSnf =
      this.props.baseSnf !== undefined && Number.isFinite(this.props.baseSnf)
        ? this.props.baseSnf
        : (this.props.milkCategory === 'COW' ? 8.5 : 9.0);

    const fatDiff = roundedFat - baseFat;
    const snfDiff = roundedSnf - baseSnf;

    const calculated =
      this.props.baseRatePerLiter +
      fatDiff * this.props.fatFactor +
      snfDiff * this.props.snfFactor;

    const rate = new Money(calculated).value;
    if (!Number.isFinite(rate) || rate <= 0) {
      throw new DomainError(
        `Calculated milk rate (${rate}) is non-positive for Fat=${roundedFat}%, SNF=${roundedSnf}%.`,
        'INVALID_RATE_CALCULATION',
        422
      );
    }

    return {
      ratePerLiter: rate,
      rule: 'TWO_AXIS_FORMULA_FALLBACK',
      totalForVolume: (vol: number) => new Money(vol * rate).value,
    };
  }
}
