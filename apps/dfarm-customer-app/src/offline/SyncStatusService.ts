import type { OutboxRepository } from './OutboxRepository';
import { sanitizeErrorMessageForLog } from './security';
import type { SyncMetadataRepository } from './SyncMetadataRepository';
import type {
  DeviceSyncLifecycleState,
  OfflineActorContext,
  SyncErrorCategory,
} from './types';

export interface OfflineSyncDiagnosticsSnapshot {
  pendingCount: number;
  inProgressCount: number;
  syncedCount: number;
  rejectedCount: number;
  rejectedAuthCount: number;
  rejectedValidationCount: number;
  quarantinedCount: number;
  conflictCount: number;
  openConflictsCount: number;
  lastSuccessfulSyncAt: string | null;
  lastAttemptAt: string | null;
  syncState: DeviceSyncLifecycleState;
  lastErrorCategory: SyncErrorCategory;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  retryScheduledAt: string | null;
  isOnline: boolean;
  hasActiveContext: boolean;
  activeScope: {
    organizationId: string;
    actorType: string;
    centerId: string | null;
  } | null;
}

export type SyncDiagnosticsListener = (snapshot: OfflineSyncDiagnosticsSnapshot) => void;

const EMPTY_SNAPSHOT: OfflineSyncDiagnosticsSnapshot = {
  pendingCount: 0,
  inProgressCount: 0,
  syncedCount: 0,
  rejectedCount: 0,
  rejectedAuthCount: 0,
  rejectedValidationCount: 0,
  quarantinedCount: 0,
  conflictCount: 0,
  openConflictsCount: 0,
  lastSuccessfulSyncAt: null,
  lastAttemptAt: null,
  syncState: 'IDLE',
  lastErrorCategory: 'NONE',
  lastErrorCode: null,
  lastErrorMessage: null,
  retryScheduledAt: null,
  isOnline: true,
  hasActiveContext: false,
  activeScope: null,
};

/**
 * Structured, credential-redacted observability & diagnostics service for the offline engine.
 * Never logs or exposes OTPs, tokens, or sensitive farmer/staff personal details.
 */
export class SyncStatusService {
  private snapshot: OfflineSyncDiagnosticsSnapshot = { ...EMPTY_SNAPSHOT };
  private readonly listeners = new Set<SyncDiagnosticsListener>();

  constructor(
    private readonly outboxRepo: OutboxRepository,
    private readonly syncMetaRepo: SyncMetadataRepository
  ) {}

  getSnapshot(): OfflineSyncDiagnosticsSnapshot {
    return { ...this.snapshot };
  }

  subscribe(listener: SyncDiagnosticsListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  updateRuntimeState(patch: Partial<OfflineSyncDiagnosticsSnapshot>): void {
    this.snapshot = {
      ...this.snapshot,
      ...patch,
      lastErrorMessage:
        patch.lastErrorMessage !== undefined
          ? sanitizeErrorMessageForLog(patch.lastErrorMessage)
          : this.snapshot.lastErrorMessage,
    };
    const next = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(next);
    }
  }

  async refreshFromStorage(
    context: OfflineActorContext | null,
    runtimePatch?: Partial<OfflineSyncDiagnosticsSnapshot>
  ): Promise<OfflineSyncDiagnosticsSnapshot> {
    if (!context) {
      this.updateRuntimeState({
        ...EMPTY_SNAPSHOT,
        isOnline: runtimePatch?.isOnline ?? this.snapshot.isOnline,
        syncState: runtimePatch?.syncState ?? 'IDLE',
        ...runtimePatch,
        hasActiveContext: false,
        activeScope: null,
      });
      return this.getSnapshot();
    }

    const [counts, meta] = await Promise.all([
      this.outboxRepo.getCounts(context),
      this.syncMetaRepo.get(context, 'outbox'),
    ]);

    this.updateRuntimeState({
      pendingCount: counts.pending,
      inProgressCount: counts.syncing,
      syncedCount: counts.synced,
      rejectedAuthCount: counts.rejectedAuth,
      rejectedValidationCount: counts.rejectedValidation,
      quarantinedCount: counts.quarantined,
      rejectedCount:
        counts.rejectedAuth + counts.rejectedValidation + counts.quarantined,
      conflictCount: counts.conflict,
      openConflictsCount: counts.openConflicts,
      lastSuccessfulSyncAt: meta?.lastSuccessAt ?? this.snapshot.lastSuccessfulSyncAt,
      lastAttemptAt: meta?.lastAttemptAt ?? this.snapshot.lastAttemptAt,
      lastErrorCode:
        runtimePatch?.lastErrorCode !== undefined
          ? runtimePatch.lastErrorCode
          : meta?.lastErrorCode ?? this.snapshot.lastErrorCode,
      lastErrorMessage:
        runtimePatch?.lastErrorMessage !== undefined
          ? runtimePatch.lastErrorMessage
          : meta?.lastErrorMessage ?? this.snapshot.lastErrorMessage,
      hasActiveContext: true,
      activeScope: {
        organizationId: context.organizationId,
        actorType: context.actorType,
        centerId: context.centerId,
      },
      ...runtimePatch,
    });

    return this.getSnapshot();
  }

  setEncryptionStatusProvider(
    provider: () => import('./types').AtRestEncryptionStatus
  ): void {
    syncEncryptionProviders.set(this, provider);
  }

  getEncryptionStatus(): import('./types').AtRestEncryptionStatus {
    const provider = syncEncryptionProviders.get(this);
    if (provider) {
      return provider();
    }
    return {
      isEncryptedAtRest: false,
      encryptionAlgorithm: null,
      encryptionVersion: 0,
      keyManagementProvider: 'none',
      lastEncryptionVerificationAt: null,
      isPayloadEncrypted: false,
      isHardwareBackedEncryption: false,
      activeKeyVersion: null,
      sqlcipherVersion: null,
      strictNonSensitiveAllowlistEnforced: true,
    };
  }
}

const syncEncryptionProviders = new WeakMap<
  SyncStatusService,
  () => import('./types').AtRestEncryptionStatus
>();
