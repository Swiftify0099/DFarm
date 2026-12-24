import type { MeasurementProvenanceDTO } from '@dfarm/shared-types';
import { Money, FatPercentage, SnfPercentage, MilkWeight } from '../value-objects/index.js';

export type IdentificationMethod = 'FACE_YUNET_SFACE' | 'RFID_TAG' | 'MANUAL_SEARCH';
export type SyncStatus = 'SYNCED_CLOUD' | 'PENDING_OFFLINE' | 'SYNC_FAILED';

export interface MilkCollectionTransactionProps {
  id: string;
  transactionCode: string;
  sessionId: string;
  dairyId: string;
  centerId: string;
  customerId: string;
  customerCode: string;
  customerName: string;
  timestamp: string;
  date: string;
  shift: 'MORNING' | 'EVENING';
  milkCategory: 'COW' | 'BUFFALO';
  weightLiters: number;
  measurementUnit?: 'KG' | 'LITERS';
  fatPercentage: number;
  snfPercentage: number | null;
  clrDensity?: number | null;
  temperatureC?: number | null;
  appliedRatePerLiter: number;
  rateChartVersion: number;
  rateChartVersionId?: string | null;
  axesMode?: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE' | null;
  measurementConfigId?: string | null;
  measurementConfigVersion?: number | null;
  pricingRule?: string | null;
  appliedRateSnapshot?: Record<string, unknown> | null;
  totalAmount: number;
  identificationMethod: IdentificationMethod;
  syncStatus: SyncStatus;
  deviceId: string;
  operatorName: string;
  idempotencyKey?: string;
  deviceCapturedAt?: string | null;
  serverReceivedAt?: string | null;
  syncedAt?: string | null;
  provenance?: MeasurementProvenanceDTO | null;
}

export class MilkCollectionTransaction {
  private props: MilkCollectionTransactionProps;

  constructor(props: MilkCollectionTransactionProps) {
    // Domain validation using value objects
    new MilkWeight(props.weightLiters);
    new FatPercentage(props.fatPercentage, props.milkCategory);
    if (props.snfPercentage !== null && props.snfPercentage !== undefined) {
      new SnfPercentage(props.snfPercentage, props.milkCategory);
    }
    new Money(props.totalAmount);

    this.props = { ...props };
  }

  public get id(): string {
    return this.props.id;
  }

  public get dairyId(): string {
    return this.props.dairyId;
  }

  public get organizationId(): string {
    return this.props.dairyId;
  }

  public get centerId(): string {
    return this.props.centerId;
  }

  public get transactionCode(): string {
    return this.props.transactionCode;
  }

  public get customerId(): string {
    return this.props.customerId;
  }

  public get customerCode(): string {
    return this.props.customerCode;
  }

  public get customerName(): string {
    return this.props.customerName;
  }

  public get weightLiters(): number {
    return this.props.weightLiters;
  }

  public get measurementUnit(): 'KG' | 'LITERS' {
    return this.props.measurementUnit === 'KG' ? 'KG' : 'LITERS';
  }

  public get axesMode(): 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE' | null | undefined {
    return this.props.axesMode;
  }

  public get milkCategory(): 'COW' | 'BUFFALO' {
    return this.props.milkCategory;
  }

  public get fatPercentage(): number {
    return this.props.fatPercentage;
  }

  public get snfPercentage(): number | null {
    return this.props.snfPercentage;
  }

  public get clrDensity(): number | null | undefined {
    return this.props.clrDensity;
  }

  public get measurementConfigId(): string | null | undefined {
    return this.props.measurementConfigId;
  }

  public get measurementConfigVersion(): number | null | undefined {
    return this.props.measurementConfigVersion;
  }

  public get pricingRule(): string | null | undefined {
    return this.props.pricingRule;
  }

  public get appliedRateSnapshot(): Record<string, unknown> | null | undefined {
    return this.props.appliedRateSnapshot;
  }

  public get date(): string {
    return this.props.date;
  }

  public get shift(): 'MORNING' | 'EVENING' {
    return this.props.shift;
  }

  public get totalAmount(): number {
    return this.props.totalAmount;
  }

  public get appliedRatePerLiter(): number {
    return this.props.appliedRatePerLiter;
  }

  public get idempotencyKey(): string | undefined {
    return this.props.idempotencyKey;
  }

  public get rateChartVersionId(): string | null | undefined {
    return this.props.rateChartVersionId;
  }

  public get deviceCapturedAt(): string | null | undefined {
    return this.props.deviceCapturedAt;
  }

  public get serverReceivedAt(): string | null | undefined {
    return this.props.serverReceivedAt;
  }

  public get provenance(): MeasurementProvenanceDTO | null | undefined {
    return this.props.provenance;
  }

  public toJSON() {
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
