import { Money, FatPercentage, SnfPercentage, MilkWeight } from '../value-objects/index.js';
export class MilkCollectionTransaction {
    props;
    constructor(props) {
        // Domain validation using value objects
        new MilkWeight(props.weightLiters);
        new FatPercentage(props.fatPercentage, props.milkCategory);
        if (props.snfPercentage !== null && props.snfPercentage !== undefined) {
            new SnfPercentage(props.snfPercentage, props.milkCategory);
        }
        new Money(props.totalAmount);
        this.props = { ...props };
    }
    get id() {
        return this.props.id;
    }
    get dairyId() {
        return this.props.dairyId;
    }
    get organizationId() {
        return this.props.dairyId;
    }
    get centerId() {
        return this.props.centerId;
    }
    get transactionCode() {
        return this.props.transactionCode;
    }
    get customerId() {
        return this.props.customerId;
    }
    get customerCode() {
        return this.props.customerCode;
    }
    get customerName() {
        return this.props.customerName;
    }
    get weightLiters() {
        return this.props.weightLiters;
    }
    get measurementUnit() {
        return this.props.measurementUnit === 'KG' ? 'KG' : 'LITERS';
    }
    get axesMode() {
        return this.props.axesMode;
    }
    get milkCategory() {
        return this.props.milkCategory;
    }
    get fatPercentage() {
        return this.props.fatPercentage;
    }
    get snfPercentage() {
        return this.props.snfPercentage;
    }
    get clrDensity() {
        return this.props.clrDensity;
    }
    get measurementConfigId() {
        return this.props.measurementConfigId;
    }
    get measurementConfigVersion() {
        return this.props.measurementConfigVersion;
    }
    get pricingRule() {
        return this.props.pricingRule;
    }
    get appliedRateSnapshot() {
        return this.props.appliedRateSnapshot;
    }
    get date() {
        return this.props.date;
    }
    get shift() {
        return this.props.shift;
    }
    get totalAmount() {
        return this.props.totalAmount;
    }
    get appliedRatePerLiter() {
        return this.props.appliedRatePerLiter;
    }
    get idempotencyKey() {
        return this.props.idempotencyKey;
    }
    get rateChartVersionId() {
        return this.props.rateChartVersionId;
    }
    get deviceCapturedAt() {
        return this.props.deviceCapturedAt;
    }
    get serverReceivedAt() {
        return this.props.serverReceivedAt;
    }
    get provenance() {
        return this.props.provenance;
    }
    toJSON() {
        return {
            ...this.props,
            quantityLiters: this.props.weightLiters,
            ratePerLiter: this.props.appliedRatePerLiter,
            animalType: this.props.milkCategory,
            receiptNumber: this.props.transactionCode,
            collectionDate: this.props.date,
            deviceCapturedAt: this.props.deviceCapturedAt || this.props.timestamp,
            serverReceivedAt: this.props.serverReceivedAt || this.props.timestamp,
            syncedAt: this.props.syncedAt || this.props.serverReceivedAt || this.props.timestamp,
            collectionTime: this.props.timestamp?.includes('T')
                ? (this.props.timestamp.split('T')[1] || '').substring(0, 5)
                : (this.props.timestamp || ''),
        };
    }
}
//# sourceMappingURL=MilkCollectionTransaction.js.map