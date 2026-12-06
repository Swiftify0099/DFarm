import { DomainError } from '../errors/index.js';
import { calculateAuthoritativeMilkPrice, } from '@dfarm/shared-types';
export class RateChart {
    props;
    constructor(props) {
        this.props = {
            ...props,
            cells: props.cells || [],
        };
    }
    get id() {
        return this.props.id;
    }
    get version() {
        return this.props.version;
    }
    get versionId() {
        return this.props.versionId;
    }
    get milkCategory() {
        return this.props.milkCategory;
    }
    get pricingType() {
        return this.props.pricingType;
    }
    get axesMode() {
        return this.props.axesMode || 'FAT_SNF';
    }
    toAuthoritativeChartInput() {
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
    calculateRate(fat, snf, degree, axesModeOverride) {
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
            throw new DomainError(result.errorMessage || 'Rate calculation failed', result.errorCode || 'RATE_CALCULATION_FAILED', status);
        }
        return {
            ratePerLiter: result.ratePerLiter,
            rule: result.calculationRule,
        };
    }
}
//# sourceMappingURL=RateChart.js.map