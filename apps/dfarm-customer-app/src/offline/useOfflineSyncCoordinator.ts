import { useEffect, useState } from 'react';
import Constants from 'expo-constants';
import { getOrCreatePersistentInstallationCredentials } from '../features/devices/deviceIdentity';
import { subscribeCustomerAuthExpired } from '../services/api-client';
import { useAuth } from '../features/auth/useAuth';
import { ConflictRepository } from './ConflictRepository';
import { ConnectivityMonitor } from './ConnectivityMonitor';
import { HttpOutboxSyncTransport } from './HttpOutboxSyncTransport';
import { getDefaultOfflineDatabase, type OfflineDatabase } from './OfflineDatabase';
import { OfflineEntityRepository } from './OfflineEntityRepository';
import { OutboxRepository } from './OutboxRepository';
import { validateOfflineActorContext } from './security';
import { SyncCoordinator, type SyncPassResult } from './SyncCoordinator';
import { SyncMetadataRepository } from './SyncMetadataRepository';
import {
  SyncStatusService,
  type OfflineSyncDiagnosticsSnapshot,
} from './SyncStatusService';
import type { OfflineActorContext } from './types';

export interface SharedOfflineEngine {
  db: OfflineDatabase;
  entityRepo: OfflineEntityRepository;
  outboxRepo: OutboxRepository;
  syncMetaRepo: SyncMetadataRepository;
  conflictRepo: ConflictRepository;
  connectivity: ConnectivityMonitor;
  statusService: SyncStatusService;
  coordinator: SyncCoordinator;
}

let sharedEngine: SharedOfflineEngine | null = null;
let hasWarnedSqlcipherUnavailable = false;

function isRunningInExpoGoRuntime(): boolean {
  const constantsAny = Constants as {
    executionEnvironment?: string;
    appOwnership?: string;
  } | undefined;
  return (
    constantsAny?.executionEnvironment === 'storeClient' ||
    constantsAny?.appOwnership === 'expo'
  );
}

export function formatOfflineInitError(
  err: unknown,
  options?: { isExpoGo?: boolean }
): { code: string; message: string; isSqlcipherUnavailable: boolean } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  if (rawMessage.includes('SQLCIPHER_UNAVAILABLE')) {
    const isExpoGo = options?.isExpoGo ?? isRunningInExpoGoRuntime();
    return {
      code: 'SQLCIPHER_UNAVAILABLE',
      isSqlcipherUnavailable: true,
      message: isExpoGo
        ? 'SQLCIPHER_UNAVAILABLE: Encrypted offline SQLite is unavailable in Expo Go because Expo Go does not bundle SQLCipher. Build and run the custom Android dev client (npx expo run:android, then npx expo start --dev-client) to enable encrypted offline storage.'
        : 'SQLCIPHER_UNAVAILABLE: Active native SQLite binary does not include SQLCipher (PRAGMA cipher_version returned empty). Rebuild and reinstall the native app binary (npx expo run:android) with expo.sqlite.useSQLCipher=true.',
    };
  }
  const match = rawMessage.match(/^([A-Z0-9_]+):/);
  return {
    code: match ? match[1]! : 'OFFLINE_DB_INIT_FAILED',
    isSqlcipherUnavailable: false,
    message: rawMessage,
  };
}

export function getSharedOfflineEngine(): SharedOfflineEngine {
  if (!sharedEngine) {
    const db = getDefaultOfflineDatabase();
    const entityRepo = new OfflineEntityRepository(db);
    const outboxRepo = new OutboxRepository(db);
    const syncMetaRepo = new SyncMetadataRepository(db);
    const conflictRepo = new ConflictRepository(db);
    const connectivity = new ConnectivityMonitor();
    const statusService = new SyncStatusService(outboxRepo, syncMetaRepo);
    statusService.setEncryptionStatusProvider(() => db.getEncryptionStatus());
    const transport = new HttpOutboxSyncTransport();
    const coordinator = new SyncCoordinator({
      db,
      outboxRepo,
      syncMetaRepo,
      conflictRepo,
      connectivity,
      statusService,
      transport,
    });

    subscribeCustomerAuthExpired(() => {
      void coordinator.setActiveContext(null).catch(() => {
        // Session teardown should not produce an unhandled rejection during logout.
      });
    });

    sharedEngine = {
      db,
      entityRepo,
      outboxRepo,
      syncMetaRepo,
      conflictRepo,
      connectivity,
      statusService,
      coordinator,
    };

    if (typeof (globalThis as any).__DEV__ === 'boolean' && (globalThis as any).__DEV__) {
      (globalThis as any).__DDFARM_OFFLINE_ENGINE__ = sharedEngine;
    }
  }
  return sharedEngine;
}

export function buildOfflineContextFromSession(
  session: any,
  installationId: string
): OfflineActorContext | null {
  if (!session || !session.token || !session.customerId || !session.dairyId) {
    return null;
  }

  const actorType = session.actorType === 'STAFF' ? 'STAFF' : 'CUSTOMER';
  const context: OfflineActorContext = {
    actorType,
    actorId: String(session.customerId),
    organizationId: String(session.dairyId),
    dairyId: String(session.dairyId),
    centerId: session.centerId ? String(session.centerId) : null,
    allowedCenterIds: Array.isArray(session.centerIds)
      ? session.centerIds.map(String)
      : session.centerId
      ? [String(session.centerId)]
      : undefined,
    deviceId: String(session.mobileDeviceId || installationId),
    personId: session.personId ? String(session.personId) : null,
    role: session.role ? String(session.role) : undefined,
    registrationStatus: session.status ? String(session.status) : undefined,
  };

  const validation = validateOfflineActorContext(context);
  return validation.valid ? context : null;
}

export function useOfflineSyncLifecycle(): OfflineSyncDiagnosticsSnapshot {
  const { session } = useAuth();
  const engine = getSharedOfflineEngine();
  const [snapshot, setSnapshot] = useState<OfflineSyncDiagnosticsSnapshot>(() =>
    engine.statusService.getSnapshot()
  );

  useEffect(() => {
    const unsub = engine.statusService.subscribe(setSnapshot);
    return unsub;
  }, [engine]);

  useEffect(() => {
    let cancelled = false;
    async function bindSession() {
      try {
        if (!session?.token) {
          await engine.coordinator.setActiveContext(null);
          return;
        }
        const creds = await getOrCreatePersistentInstallationCredentials();
        if (cancelled) return;
        const context = buildOfflineContextFromSession(session, creds.installationId);
        await engine.coordinator.setActiveContext(context);
      } catch (err) {
        if (cancelled) return;
        const formatted = formatOfflineInitError(err);
        engine.statusService.updateRuntimeState({
          syncState: 'ERROR',
          hasActiveContext: false,
          activeScope: null,
          lastErrorCode: formatted.code,
          lastErrorMessage: formatted.message,
        });
        if (typeof (globalThis as any).__DEV__ === 'boolean' && (globalThis as any).__DEV__) {
          if (formatted.isSqlcipherUnavailable) {
            if (!hasWarnedSqlcipherUnavailable) {
              hasWarnedSqlcipherUnavailable = true;
              console.warn(`[offline] ${formatted.message}`);
            }
          } else {
            console.warn(`[offline] Failed to initialize offline sync engine: ${formatted.message}`);
          }
        }
      }
    }
    void bindSession();
    return () => {
      cancelled = true;
    };
  }, [
    engine,
    session?.token,
    session?.actorType,
    session?.customerId,
    session?.dairyId,
    session?.centerId,
    session?.role,
    session?.status,
    session?.mobileDeviceId,
  ]);

  return snapshot;
}

export function useOfflineSyncStatus(): OfflineSyncDiagnosticsSnapshot {
  const engine = getSharedOfflineEngine();
  const [snapshot, setSnapshot] = useState<OfflineSyncDiagnosticsSnapshot>(() =>
    engine.statusService.getSnapshot()
  );

  useEffect(() => {
    const unsub = engine.statusService.subscribe(setSnapshot);
    return unsub;
  }, [engine]);

  return snapshot;
}

export async function triggerManualOfflineSync(): Promise<SyncPassResult> {
  return getSharedOfflineEngine().coordinator.syncNow('manual_ui_trigger');
}
