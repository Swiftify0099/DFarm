import { DomainError } from '../errors/index.js';
import { calculateAuthoritativeMilkPrice, resolveRateChartAxesMode, } from '@dfarm/shared-types';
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
    get centerId() {
        return this.props.centerId ?? null;
    }
    get centerScope() {
        if (this.props.centerScope === 'CENTER_SPECIFIC')
            return 'CENTER_SPECIFIC';
        if (this.props.centerScope === 'ORGANIZATION_WIDE')
            return 'ORGANIZATION_WIDE';
        return this.props.centerId ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE';
    }
    get axesMode() {
        const res = this.resolveAxesMode();
        return res.axesMode ?? undefined;
    }
    resolveAxesMode() {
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
    requireResolvedAxesMode() {
        const res = this.resolveAxesMode();
        if (!res.isResolved || !res.axesMode) {
            throw new DomainError(res.errorMessage || `Rate chart v${this.props.version} is missing configured pricing axes.`, res.errorCode || 'LEGACY_RATE_CHART_AXES_UNCONFIGURED', 422, {
                rateChartId: this.props.id,
                rateChartVersionId: this.props.versionId,
                rateChartVersion: this.props.version,
                milkCategory: this.props.milkCategory,
                centerId: this.props.centerId ?? null,
                scope: this.props.centerScope || (this.props.centerId ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE'),
            });
        }
        return res.axesMode;
    }
    toAuthoritativeChartInput() {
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
    calculateRate(fat, snf, degree, _deprecatedAxesModeOverride) {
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
            throw new DomainError(result.errorMessage || 'Rate calculation failed', result.errorCode || 'RATE_CALCULATION_FAILED', status);
        }
        return {
            ratePerLiter: result.ratePerLiter,
            rule: result.calculationRule,
        };
    }
}
//# sourceMappingURL=RateChart.js.map