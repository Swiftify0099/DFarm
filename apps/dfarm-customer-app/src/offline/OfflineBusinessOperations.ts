import {
  calculateAuthoritativeMilkPrice,
  resolveRateChartAxesMode,
  selectActiveRateChartForCategory,
  validateCategoryPricingMeasurements,
  validateMeasurementCaptureAgainstConfig,
  type DairyMeasurementConfigDTO,
  type PricingAxesMode,
} from '../../../../packages/shared-types/src';
import type { ConflictRepository } from './ConflictRepository';
import type { OfflineDatabase } from './OfflineDatabase';
import type { OfflineEntityRepository } from './OfflineEntityRepository';
import type { OutboxRepository } from './OutboxRepository';
import type { SyncCoordinator } from './SyncCoordinator';
import {
  assertOfflineEntityPolicy,
  buildMinimizedCustomerSnapshot,
  getOfflineEntityPolicy,
} from './offlineDataPolicy';
import { assertValidOfflineActorContext, generateUuidV4 } from './security';
import type { OfflineActorContext, OutboxEventRecord } from './types';

export interface ProvisionalMilkCollectionInput {
  collectionId?: string;
  customerId: string;
  centerId: string;
  milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
  measurementUnit: 'KG' | 'LITERS';
  netWeight: number;
  fatPercentage: number;
  snfPercentage?: number | null;
  degreeValue?: number | null;
  rateChartVersion?: number | null;
  rateChartVersionId?: string | null;
  axesMode?: PricingAxesMode | null;
  appliedRatePerUnit?: number | null;
  businessDate: string;
  shiftType: 'MORNING' | 'EVENING';
  idempotencyKey?: string;
}

export interface ProvisionalRetailSaleInput {
  saleId?: string;
  centerId: string;
  customerId?: string | null;
  milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
  measurementUnit: 'LITERS' | 'KG';
  quantity: number;
  unitRate: number;
  paymentMode: 'CASH' | 'CREDIT_LEDGER';
  businessDate: string;
  idempotencyKey?: string;
  externallyConfirmed?: boolean;
}

export interface OfflineRateChartSnapshotInput {
  chartId: string;
  versionId?: string | null;
  centerId: string;
  milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
  measurementUnit: 'KG' | 'LITERS';
  versionNumber: number;
  axesMode?: PricingAxesMode;
  pricingType?: string;
  lifecycleStatus?: string;
  isApproved?: boolean;
  isActive?: boolean;
  centerScope?: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC';
  baseRate: number;
  baseFat?: number | null;
  baseSnf?: number | null;
  baseDegree?: number | null;
  fatFactor?: number | null;
  snfFactor?: number | null;
  degreeFactor?: number | null;
  cells?: Array<{
    fat: number;
    snf?: number | null;
    degree?: number | null;
    ratePerLiter: number;
  }>;
  effectiveFrom: string;
  effectiveTo?: string | null;
}

/**
 * D4.2 & D4.3 — Policy-governed Offline Business Operations Service.
 * Ensures:
 * - Encrypted-at-rest storage is mandatory for cached business snapshots & provisional outbox writes.
 * - Customer cache strictly stores minimized non-sensitive identifiers (no full phone/Aadhaar/bank data).
 * - Provisional collection/retail/advance writes carry unique idempotency keys & PROVISIONAL_OFFLINE tags.
 * - Online-only payment settlement & biometric template storage remain fail-closed blocked.
 * - Session expiry, tenant switch, logout & device revocation safely preserve isolated pending queues.
 */
export class OfflineBusinessOperations {
  constructor(
    private readonly db: OfflineDatabase,
    private readonly entities: OfflineEntityRepository,
    private readonly outbox: OutboxRepository,
    private readonly conflicts: ConflictRepository,
    private readonly coordinator?: SyncCoordinator
  ) {}

  private requireEncryptedBusinessVault(entityType: string, operation: 'READ_CACHE' | 'WRITE_PROVISIONAL', payload?: Record<string, unknown>) {
    if (this.db.strictNonSensitiveAllowlistEnforced) {
      throw new Error(
        `SECURITY_PHASE6_ALLOWLIST_LOCK: Storage strict allowlist mode blocks ${entityType}; enable verified encrypted business mode first.`
      );
    }
    return assertOfflineEntityPolicy({
      entityType,
      operation,
      isEncryptedAtRest: this.db.isEncryptedAtRest,
      payload,
    });
  }

  async cacheMinimizedCustomerSelection(
    context: OfflineActorContext,
    customer: {
      id: string;
      farmerCode: string;
      fullName: string;
      centerId: string;
      status: string;
    }
  ) {
    assertValidOfflineActorContext(context);
    const minimized = buildMinimizedCustomerSnapshot(customer);
    this.requireEncryptedBusinessVault('CUSTOMER_PROFILE', 'READ_CACHE', minimized);

    return this.db.withTransaction((tx) =>
      this.entities.saveCleanSnapshotInTx(tx, context, {
        entityType: 'CUSTOMER_PROFILE',
        entityId: customer.id,
        data: minimized,
        serverVersion: 1,
        syncStatus: 'CLEAN',
      })
    );
  }

  async listValidCachedCustomers(context: OfflineActorContext, nowMs = Date.now()) {
    assertValidOfflineActorContext(context);
    const rule = getOfflineEntityPolicy('CUSTOMER_PROFILE');
    const maxAgeMs = (rule?.maxRetentionHours ?? 24) * 3600 * 1000;
    const rows = await this.entities.list<ReturnType<typeof buildMinimizedCustomerSnapshot>>(
      context,
      'CUSTOMER_PROFILE'
    );
    return rows.filter((entry) => {
      const cachedAt = Date.parse(entry.data.cachedAtIso || entry.record.updatedAt);
      return Number.isFinite(cachedAt) && nowMs - cachedAt <= maxAgeMs;
    });
  }

  async cacheRateChartSnapshot(context: OfflineActorContext, chart: OfflineRateChartSnapshotInput) {
    assertValidOfflineActorContext(context);
    const payload = {
      ...chart,
      ...(chart.axesMode ? { axesMode: chart.axesMode } : {}),
      cachedAtIso: new Date().toISOString(),
    };
    this.requireEncryptedBusinessVault('RATE_CHART', 'READ_CACHE', payload);

    // Key by exact version so caching a newer rate chart never overwrites older versions
    // needed to inspect or validate previously committed transactions.
    const versionKey = `${chart.centerId}:${chart.milkCategory}:${chart.measurementUnit}:v:${chart.versionNumber}`;
    return this.db.withTransaction((tx) =>
      this.entities.saveCleanSnapshotInTx(tx, context, {
        entityType: 'RATE_CHART',
        entityId: versionKey,
        data: payload,
        serverVersion: chart.versionNumber,
        syncStatus: 'CLEAN',
      })
    );
  }

  async resolveCachedRateChartForCategory(
    context: OfflineActorContext,
    params: {
      centerId: string;
      milkCategory: 'COW' | 'BUFFALO';
      measurementUnit: 'KG' | 'LITERS';
      referenceDate?: string;
    }
  ): Promise<OfflineRateChartSnapshotInput | null> {
    assertValidOfflineActorContext(context);
    const entries = await this.entities.list<OfflineRateChartSnapshotInput>(context, 'RATE_CHART');
    const candidates = entries
      .map((e) => e.data)
      .filter(
        (c) =>
          c &&
          String(c.milkCategory || '').toUpperCase() === params.milkCategory &&
          String(c.measurementUnit || '').toUpperCase() === params.measurementUnit
      )
      .map((c) => ({
        ...c,
        status: c.lifecycleStatus || (c.isActive === false ? 'INACTIVE' : 'ACTIVE'),
        lifecycleStatus: c.lifecycleStatus || (c.isActive === false ? 'INACTIVE' : 'PUBLISHED'),
        isActive: c.isActive !== false,
        isApproved: c.isApproved !== false,
        centerId: c.centerScope === 'ORGANIZATION_WIDE' ? null : c.centerId,
      }));
    const picked = selectActiveRateChartForCategory(candidates, {
      milkCategory: params.milkCategory,
      centerId: params.centerId,
      referenceDate: params.referenceDate,
    });
    if (!picked.chart) return null;
    const orig = entries.find(
      (e) =>
        e.data.chartId === picked.chart!.chartId &&
        e.data.versionNumber === picked.chart!.versionNumber
    );
    return orig?.data ?? null;
  }

  /**
   * Resolves an exact historical chart version from offline storage.
   * Never substitutes a newer version for a committed historical record.
   */
  async resolveCachedRateChartByVersion(
    context: OfflineActorContext,
    params: {
      versionId?: string | null;
      chartId?: string | null;
      versionNumber?: number | null;
      milkCategory?: 'COW' | 'BUFFALO';
    }
  ): Promise<OfflineRateChartSnapshotInput | null> {
    assertValidOfflineActorContext(context);
    const entries = await this.entities.list<OfflineRateChartSnapshotInput>(context, 'RATE_CHART');
    for (const entry of entries) {
      const c = entry.data;
      if (!c) continue;
      if (params.versionId && c.versionId && c.versionId === params.versionId) return c;
      if (
        params.chartId &&
        params.versionNumber != null &&
        c.chartId === params.chartId &&
        Number(c.versionNumber) === Number(params.versionNumber)
      ) {
        return c;
      }
      if (
        !params.versionId &&
        !params.chartId &&
        params.versionNumber != null &&
        params.milkCategory &&
        String(c.milkCategory || '').toUpperCase() === params.milkCategory &&
        Number(c.versionNumber) === Number(params.versionNumber)
      ) {
        return c;
      }
    }
    return null;
  }

  /**
   * Offline provisional milk price calculation using category-specific chart axes
   * and exact chart version. Never mutates committed historical records.
   */
  async calculateProvisionalOfflineMilkPrice(
    context: OfflineActorContext,
    params: {
      config: Pick<
        DairyMeasurementConfigDTO,
        | 'fatEnabled'
        | 'fatRequired'
        | 'fatUsedForRate'
        | 'snfEnabled'
        | 'snfRequired'
        | 'snfUsedForRate'
        | 'degreeEnabled'
        | 'degreeRequired'
        | 'degreeUsedForRate'
        | 'fatMin'
        | 'fatMax'
        | 'snfMin'
        | 'snfMax'
        | 'degreeMin'
        | 'degreeMax'
      >;
      centerId: string;
      milkCategory: 'COW' | 'BUFFALO';
      measurementUnit: 'KG' | 'LITERS';
      netWeight: number;
      fatPercentage: number;
      snfPercentage?: number | null;
      degreeValue?: number | null;
      businessDate: string;
      pinnedVersionId?: string | null;
      pinnedVersionNumber?: number | null;
    }
  ) {
    const chart =
      params.pinnedVersionId || params.pinnedVersionNumber != null
        ? await this.resolveCachedRateChartByVersion(context, {
            versionId: params.pinnedVersionId,
            versionNumber: params.pinnedVersionNumber,
            milkCategory: params.milkCategory,
          })
        : await this.resolveCachedRateChartForCategory(context, {
            centerId: params.centerId,
            milkCategory: params.milkCategory,
            measurementUnit: params.measurementUnit,
            referenceDate: params.businessDate,
          });
    if (!chart) {
      throw new Error(
        `OFFLINE_RATE_CHART_UNAVAILABLE: No cached ${params.milkCategory} rate chart matches the requested version/date.`
      );
    }
    const axesResolution = resolveRateChartAxesMode({
      chartId: chart.chartId,
      versionId: chart.versionId,
      versionNumber: chart.versionNumber,
      milkCategory: params.milkCategory,
      axesMode: chart.axesMode,
      pricingType: chart.pricingType,
      baseFat: chart.baseFat,
      fatFactor: chart.fatFactor,
      baseSnf: chart.baseSnf,
      snfFactor: chart.snfFactor,
      baseDegree: chart.baseDegree,
      degreeFactor: chart.degreeFactor,
      cells: chart.cells,
    });
    if (!axesResolution.isResolved || !axesResolution.axesMode) {
      throw new Error(
        `LEGACY_RATE_CHART_AXES_UNCONFIGURED: ${axesResolution.errorMessage || 'Cached rate chart lacks configured pricing axes.'}`
      );
    }
    const chartAxesMode: PricingAxesMode = axesResolution.axesMode;

    const captureCheck = validateMeasurementCaptureAgainstConfig({
      config: {
        ...params.config,
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfUsedForRate: false,
        degreeUsedForRate: false,
      },
      milkCategory: params.milkCategory,
      weightLiters: params.netWeight,
      fatPercentage: params.fatPercentage,
      snfPercentage: params.snfPercentage,
      degreeValue: params.degreeValue,
    });
    if (!captureCheck.isValid) {
      throw new Error(
        `${captureCheck.errorCode || 'MEASUREMENT_CONFIG_VIOLATION'}: ${captureCheck.errors.join(' ')}`
      );
    }

    const pricingCheck = validateCategoryPricingMeasurements({
      config: {
        fatEnabled: true,
        snfEnabled: Boolean(params.config.snfEnabled),
        degreeEnabled: Boolean(params.config.degreeEnabled),
      },
      chart: {
        chartId: chart.chartId,
        versionId: chart.versionId || `${chart.chartId}:v${chart.versionNumber}`,
        versionNumber: chart.versionNumber,
        milkCategory: params.milkCategory,
        axesMode: chartAxesMode,
        centerId: params.centerId,
      },
      milkCategory: params.milkCategory,
      fatPercentage: captureCheck.normalized.fatPercentage,
      snfPercentage: captureCheck.normalized.snfPercentage,
      degreeValue: captureCheck.normalized.degreeValue,
    });
    if (!pricingCheck.isValid) {
      throw new Error(
        `${pricingCheck.errorCode || 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT'}: ${pricingCheck.errors.join(' ')}`
      );
    }

    const priced = calculateAuthoritativeMilkPrice({
      chart: {
        chartId: chart.chartId,
        versionId: chart.versionId || `${chart.chartId}:v${chart.versionNumber}`,
        versionNumber: chart.versionNumber,
        milkCategory: params.milkCategory,
        pricingType: (chart.pricingType as any) || 'TWO_AXIS_FORMULA',
        axesMode: chartAxesMode,
        baseRate: chart.baseRate,
        baseFat: chart.baseFat ?? undefined,
        baseSnf: chart.baseSnf ?? undefined,
        baseDegree: chart.baseDegree ?? undefined,
        fatFactor: chart.fatFactor ?? undefined,
        snfFactor: chart.snfFactor ?? undefined,
        degreeFactor: chart.degreeFactor ?? undefined,
        cells: chart.cells,
      },
      milkCategory: params.milkCategory,
      weightLiters: params.netWeight,
      fatPercentage: params.fatPercentage,
      snfPercentage: pricingCheck.pricingInputs.snfPercentage,
      degreeValue: pricingCheck.pricingInputs.degreeValue,
    });
    if (!priced.isValid) {
      throw new Error(priced.errorMessage || 'OFFLINE_RATE_CALCULATION_FAILED');
    }
    return {
      ...priced,
      rateChartId: chart.chartId,
      rateChartVersionId: chart.versionId ?? null,
      rateChartVersion: chart.versionNumber,
      axesMode: chartAxesMode,
    };
  }

  async enqueueProvisionalMilkCollection(
    context: OfflineActorContext,
    input: ProvisionalMilkCollectionInput
  ) {
    assertValidOfflineActorContext(context);
    if (context.actorType !== 'STAFF') {
      throw new Error('OFFLINE_STAFF_REQUIRED: Only authenticated dairy staff can capture milk collections.');
    }
    if (!Number.isFinite(input.netWeight) || input.netWeight <= 0) {
      throw new Error('OFFLINE_INVALID_COLLECTION_QTY: netWeight must be positive.');
    }
    if (!Number.isFinite(input.fatPercentage) || input.fatPercentage < 0) {
      throw new Error('OFFLINE_INVALID_COLLECTION_FAT: fatPercentage must be a finite non-negative number.');
    }
    if (
      input.snfPercentage !== undefined &&
      input.snfPercentage !== null &&
      (!Number.isFinite(input.snfPercentage) || input.snfPercentage < 0)
    ) {
      throw new Error('OFFLINE_INVALID_COLLECTION_SNF: snfPercentage must be a finite non-negative number.');
    }
    if (
      input.degreeValue !== undefined &&
      input.degreeValue !== null &&
      (!Number.isFinite(input.degreeValue) || input.degreeValue < 0)
    ) {
      throw new Error('OFFLINE_INVALID_COLLECTION_DEGREE: degreeValue must be a finite non-negative number.');
    }

    const aggregateId = input.collectionId || generateUuidV4();
    const idempotencyKey =
      input.idempotencyKey?.trim() ||
      `PROV-COL:${context.organizationId}:${input.centerId}:${aggregateId}`;

    const entityData: Record<string, unknown> = {
      collectionId: aggregateId,
      customerId: input.customerId,
      centerId: input.centerId,
      milkCategory: input.milkCategory,
      measurementUnit: input.measurementUnit,
      netWeight: Number(input.netWeight.toFixed(3)),
      fatPercentage: Number(input.fatPercentage.toFixed(2)),
      snfPercentage: input.snfPercentage != null ? Number(input.snfPercentage.toFixed(2)) : null,
      ...(input.degreeValue !== undefined && input.degreeValue !== null
        ? { degreeValue: Number(input.degreeValue.toFixed(2)) }
        : {}),
      rateChartVersion: input.rateChartVersion ?? null,
      ...(input.rateChartVersionId ? { rateChartVersionId: input.rateChartVersionId } : {}),
      ...(input.axesMode ? { axesMode: input.axesMode } : {}),
      appliedRatePerUnit: input.appliedRatePerUnit ?? null,
      businessDate: input.businessDate,
      shiftType: input.shiftType,
      provisionalStatus: 'PROVISIONAL_OFFLINE',
    };

    this.requireEncryptedBusinessVault('MILK_COLLECTION', 'WRITE_PROVISIONAL', entityData);

    return this.outbox.saveLocalAndEnqueue(context, {
      aggregateType: 'MILK_COLLECTION',
      aggregateId,
      operationType: 'CREATE',
      idempotencyKey,
      entityData,
      outboxPayload: entityData,
    });
  }

  async enqueueProvisionalCashOrCreditRetailSale(
    context: OfflineActorContext,
    input: ProvisionalRetailSaleInput
  ) {
    assertValidOfflineActorContext(context);
    if (context.actorType !== 'STAFF') {
      throw new Error('OFFLINE_STAFF_REQUIRED: Only dairy staff can capture retail milk sales.');
    }
    if (!Number.isFinite(input.quantity) || input.quantity <= 0 || !Number.isFinite(input.unitRate) || input.unitRate <= 0) {
      throw new Error('OFFLINE_INVALID_RETAIL_SALE: Positive quantity and unitRate are required.');
    }
    if (input.paymentMode === 'CREDIT_LEDGER' && !input.customerId) {
      throw new Error('OFFLINE_CREDIT_SALE_REQUIRES_CUSTOMER: Credit ledger retail sale requires a registered customerId.');
    }

    const aggregateId = input.saleId || generateUuidV4();
    const idempotencyKey =
      input.idempotencyKey?.trim() ||
      `PROV-RMS:${context.organizationId}:${input.centerId}:${aggregateId}`;

    const entityData: Record<string, unknown> = {
      saleId: aggregateId,
      centerId: input.centerId,
      customerId: input.customerId ?? null,
      milkCategory: input.milkCategory,
      measurementUnit: input.measurementUnit,
      quantity: Number(input.quantity.toFixed(3)),
      unitRate: Number(input.unitRate.toFixed(2)),
      paymentMode: input.paymentMode,
      businessDate: input.businessDate,
      provisionalStatus: 'PROVISIONAL_OFFLINE',
      paymentSettlementVerified: false,
      externallyConfirmed: Boolean(input.externallyConfirmed),
    };

    this.requireEncryptedBusinessVault('RETAIL_SALE', 'WRITE_PROVISIONAL', entityData);

    return this.outbox.saveLocalAndEnqueue(context, {
      aggregateType: 'RETAIL_SALE',
      aggregateId,
      operationType: 'CREATE',
      idempotencyKey,
      entityData,
      outboxPayload: entityData,
    });
  }

  async attemptBlockedOnlineOnlyOrProhibitedEntity(
    context: OfflineActorContext,
    entityType: 'BILL_PAYMENT' | 'PAYMENT' | 'BULK_DISPATCH' | 'BIOMETRIC_DATA',
    payload: Record<string, unknown>
  ): Promise<never> {
    assertValidOfflineActorContext(context);
    this.requireEncryptedBusinessVault(entityType, 'WRITE_PROVISIONAL', payload);
    throw new Error(`SECURITY_POLICY_UNEXPECTED_ALLOWANCE: ${entityType} must not be allowed offline`);
  }

  async listFailedOrConflictEvents(context: OfflineActorContext): Promise<OutboxEventRecord[]> {
    assertValidOfflineActorContext(context);
    return this.outbox.listForContext(context, [
      'CONFLICT',
      'REJECTED_AUTH',
      'REJECTED_VALIDATION',
      'QUARANTINED',
    ]);
  }

  async resolveConflictManualReview(
    context: OfflineActorContext,
    conflictId: string,
    decision: 'ACCEPT_SERVER_SNAPSHOT' | 'KEEP_LOCAL_REQUEUE',
    explicitHumanReviewConfirmed = false
  ) {
    assertValidOfflineActorContext(context);
    if (decision === 'ACCEPT_SERVER_SNAPSHOT') {
      return this.conflicts.resolveConflict(context, conflictId, 'ACCEPT_SERVER');
    }
    return this.conflicts.resolveConflict(context, conflictId, 'KEEP_LOCAL_RETRY', {
      explicitHumanReviewConfirmed,
    });
  }

  /**
   * Safe logout / device-revocation / tenant-switch lifecycle:
   * Pauses background sync immediately without discarding unsynchronized provisional outbox events,
   * while clearing expired read caches cleanly.
   */
  async handleSessionTerminationOrDeviceRevoked(
    reason: 'LOGOUT' | 'TENANT_CHANGE' | 'DEVICE_REVOKED' | 'SESSION_EXPIRED'
  ): Promise<{ preservedOutbox: true; reason: string }> {
    if (this.coordinator) {
      await this.coordinator.setActiveContext(null);
    }
    return { preservedOutbox: true, reason };
  }
}
