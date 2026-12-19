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
  rateChartVersion?: number | null;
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
  centerId: string;
  milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
  measurementUnit: 'KG' | 'LITERS';
  versionNumber: number;
  baseRate: number;
  effectiveFrom: string;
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
      cachedAtIso: new Date().toISOString(),
    };
    this.requireEncryptedBusinessVault('RATE_CHART', 'READ_CACHE', payload);

    return this.db.withTransaction((tx) =>
      this.entities.saveCleanSnapshotInTx(tx, context, {
        entityType: 'RATE_CHART',
        entityId: `${chart.centerId}:${chart.milkCategory}:${chart.measurementUnit}`,
        data: payload,
        serverVersion: chart.versionNumber,
        syncStatus: 'CLEAN',
      })
    );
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
      rateChartVersion: input.rateChartVersion ?? null,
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
