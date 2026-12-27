import {
  ConflictRepository,
  ConnectivityMonitor,
  OfflineEntityRepository,
  OutboxRepository,
  SyncCoordinator,
  SyncMetadataRepository,
  SyncStatusService,
  type OfflineActorContext,
  type OutboxEventRecord,
  type OutboxSyncTransport,
  type OutboxSyncTransportResponse,
} from '../offline';
import { createNodeSqliteOfflineDb } from './helpers/nodeSqliteTestDriver';

const STAFF_CENTER_A: OfflineActorContext = {
  actorType: 'STAFF',
  actorId: 'staff-A-11111111-1111-4111-8111-111111111111',
  organizationId: 'org-11111111-1111-4111-8111-111111111111',
  dairyId: 'org-11111111-1111-4111-8111-111111111111',
  centerId: 'ctr-A-11111111-1111-4111-8111-111111111111',
  allowedCenterIds: ['ctr-A-11111111-1111-4111-8111-111111111111'],
  deviceId: 'dev-staff-A1',
  role: 'COLLECTION_OPERATOR',
};

const STAFF_CENTER_B: OfflineActorContext = {
  actorType: 'STAFF',
  actorId: 'staff-B-22222222-2222-4222-8222-222222222222',
  organizationId: STAFF_CENTER_A.organizationId,
  dairyId: STAFF_CENTER_A.organizationId,
  centerId: 'ctr-B-22222222-2222-4222-8222-222222222222',
  allowedCenterIds: ['ctr-B-22222222-2222-4222-8222-222222222222'],
  deviceId: 'dev-staff-B1',
  role: 'SUPERVISOR',
};

const FARMER_APPROVED: OfflineActorContext = {
  actorType: 'CUSTOMER',
  actorId: 'cust-11111111-1111-4111-8111-111111111111',
  organizationId: STAFF_CENTER_A.organizationId,
  dairyId: STAFF_CENTER_A.organizationId,
  centerId: STAFF_CENTER_A.centerId,
  allowedCenterIds: [STAFF_CENTER_A.centerId!],
  deviceId: 'dev-farmer-1',
  role: 'FARMER_CUSTOMER',
  registrationStatus: 'APPROVED',
};

function setupHarness(options?: {
  initialOnline?: boolean;
  handler?: (events: OutboxEventRecord[]) => Promise<OutboxSyncTransportResponse>;
  maxAttempts?: number;
  nowFn?: () => number;
}) {
  const db = createNodeSqliteOfflineDb(':memory:');
  const entityRepo = new OfflineEntityRepository(db);
  const outboxRepo = new OutboxRepository(db);
  const syncMetaRepo = new SyncMetadataRepository(db);
  const conflictRepo = new ConflictRepository(db);
  const connectivity = new ConnectivityMonitor({
    initialOnline: options?.initialOnline ?? true,
    attachPlatformListeners: false,
  });
  const statusService = new SyncStatusService(outboxRepo, syncMetaRepo);
  const sentBatches: OutboxEventRecord[][] = [];

  let currentHandler =
    options?.handler ||
    (async (events: OutboxEventRecord[]): Promise<OutboxSyncTransportResponse> => ({
      httpStatus: 200,
      results: events.map((ev, idx) => ({
        eventId: ev.id,
        idempotencyKey: ev.idempotencyKey,
        status: 'APPLIED',
        serverRecordId: `srv-${idx + 1}`,
        serverVersion: 1,
        serverSnapshot: JSON.parse(ev.payloadJson),
      })),
    }));

  const transport: OutboxSyncTransport = {
    async sendBatch(events) {
      sentBatches.push(events);
      return currentHandler(events);
    },
  };

  const coordinator = new SyncCoordinator(
    {
      db,
      outboxRepo,
      syncMetaRepo,
      conflictRepo,
      connectivity,
      statusService,
      transport,
    },
    {
      batchSize: 5,
      baseBackoffMs: 1000,
      maxBackoffMs: 16000,
      jitterRatio: 0,
      maxAttempts: options?.maxAttempts ?? 4,
      nowFn: options?.nowFn ?? (() => Date.parse('2026-06-01T12:00:00.000Z')),
    }
  );

  return {
    db,
    entityRepo,
    outboxRepo,
    syncMetaRepo,
    conflictRepo,
    connectivity,
    statusService,
    coordinator,
    sentBatches,
    setHandler(fn: (events: OutboxEventRecord[]) => Promise<OutboxSyncTransportResponse>) {
      currentHandler = fn;
    },
  };
}

describe('Phase 5 Gate 5.3 & 5.5: SyncCoordinator, Response Handling, Concurrency & Actor/Tenant Security', () => {
  it('holds queue cleanly offline, auto-syncs upon reconnect, and prevents concurrent duplicate workers', async () => {
    let releaseSlowTransport!: () => void;
    const h = setupHarness({
      initialOnline: false,
      handler: async (events) => {
        await new Promise<void>((resolve) => {
          releaseSlowTransport = resolve;
        });
        return {
          httpStatus: 200,
          results: events.map((ev) => ({
            eventId: ev.id,
            idempotencyKey: ev.idempotencyKey,
            status: 'APPLIED',
            serverRecordId: 'srv-1',
            serverVersion: 1,
          })),
        };
      },
    });

    await h.db.initialize();
    await h.outboxRepo.saveLocalAndEnqueue(STAFF_CENTER_A, {
      aggregateType: 'CLIENT_NOTE',
      aggregateId: 'note-sync-1',
      operationType: 'CREATE',
      idempotencyKey: 'key-sync-1',
      entityData: { note: 'offline capture' },
    });

    await h.coordinator.setActiveContext(STAFF_CENTER_A);
    // Offline -> zero transport attempts
    const offlinePass = await h.coordinator.syncNow('manual');
    expect(offlinePass.executed).toBe(false);
    expect(offlinePass.reason).toBe('OFFLINE');
    expect(h.sentBatches).toHaveLength(0);
    expect(h.statusService.getSnapshot().pendingCount).toBe(1);
    expect(h.statusService.getSnapshot().syncState).toBe('OFFLINE');

    // Connectivity returns -> reconnect triggers worker automatically
    h.connectivity.setOnline(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(h.sentBatches).toHaveLength(1);

    // Concurrent second syncNow call while in-flight MUST NOT start a duplicate worker
    const concurrentResult = await h.coordinator.syncNow('concurrent_attempt');
    expect(concurrentResult.executed).toBe(false);
    expect(concurrentResult.reason).toBe('CONCURRENT_SYNC_IN_PROGRESS');
    expect(h.coordinator.getConcurrentBlockedCount()).toBe(1);

    releaseSlowTransport();
    await new Promise((r) => setTimeout(r, 30));

    const snap = h.statusService.getSnapshot();
    expect(snap.syncedCount).toBe(1);
    expect(snap.pendingCount).toBe(0);
    expect(snap.syncState).toBe('IDLE');
    expect(snap.lastSuccessfulSyncAt).not.toBeNull();

    h.coordinator.destroy();
    await h.db.close();
  });

  it('classifies Timeout, 401 Auth Pause, 403 Forbidden, 422 Validation, 429 Retry-After, and 5xx Backoff accurately', async () => {
    let nowMs = Date.parse('2026-06-01T12:00:00.000Z');
    const h = setupHarness({ initialOnline: true, maxAttempts: 3, nowFn: () => nowMs });
    await h.db.initialize();
    await h.coordinator.setActiveContext(FARMER_APPROVED, { autoSync: false });

    const evTimeout = await h.outboxRepo.saveLocalAndEnqueue(FARMER_APPROVED, {
      aggregateType: 'CLIENT_NOTE',
      aggregateId: 'agg-timeout',
      operationType: 'CREATE',
      idempotencyKey: 'idem-timeout',
      entityData: { x: 1 },
    });

    // 1. Timeout keeps same idempotencyKey & schedules retry
    h.setHandler(async () => ({
      httpStatus: 408,
      errorCode: 'REQUEST_TIMEOUT',
      errorMessage: 'Network request timed out Bearer secret.jwt.token',
    }));
    const pTimeout = await h.coordinator.syncNow('test_timeout');
    expect(pTimeout.retriedCount).toBe(1);
    const evAfterTimeout = await h.db.readOnly((tx) =>
      tx.getOutboxEventById(evTimeout.event.id)
    );
    expect(evAfterTimeout?.status).toBe('PENDING');
    expect(evAfterTimeout?.attemptCount).toBe(1);
    expect(evAfterTimeout?.idempotencyKey).toBe('idem-timeout');
    expect(evAfterTimeout?.lastErrorCategory).toBe('TIMEOUT');
    expect(evAfterTimeout?.lastErrorMessage).toContain('Bearer [REDACTED]');

    // Advance past backoff -> 2. 429 respects explicit Retry-After header (120s)
    nowMs += 5000;
    h.setHandler(async () => ({
      httpStatus: 429,
      retryAfterSeconds: 120,
      errorCode: 'RATE_LIMITED',
      errorMessage: 'Slow down',
    }));
    await h.coordinator.syncNow('test_429');
    const evAfter429 = await h.db.readOnly((tx) => tx.getOutboxEventById(evTimeout.event.id));
    expect(evAfter429?.status).toBe('PENDING');
    expect(evAfter429?.lastErrorCategory).toBe('RATE_LIMITED_429');
    expect(evAfter429?.nextRetryAt).toBe(new Date(nowMs + 120 * 1000).toISOString());

    // Advance past Retry-After -> 3. 401 pauses auth without rejecting item
    nowMs += 125 * 1000;
    h.setHandler(async () => ({
      httpStatus: 401,
      errorCode: 'TOKEN_EXPIRED',
      errorMessage: 'JWT expired',
    }));
    const p401 = await h.coordinator.syncNow('test_401');
    expect(p401.pausedForAuth).toBe(true);
    expect(h.statusService.getSnapshot().syncState).toBe('PAUSED_AUTH');
    const blockedWhilePaused = await h.coordinator.syncNow('while_paused');
    expect(blockedWhilePaused.reason).toBe('PAUSED_AUTH');

    // Resume after auth -> 4. Missing ACK preserves event safely, next retry gets DUPLICATE ack and marks SYNCED
    h.setHandler(async () => ({ httpStatus: 200, results: [] }));
    await h.coordinator.resumeAfterAuth(true);
    const evAfterMissingAck = await h.db.readOnly((tx) =>
      tx.getOutboxEventById(evTimeout.event.id)
    );
    expect(evAfterMissingAck?.status).toBe('PENDING');
    expect(evAfterMissingAck?.lastErrorCode).toBe('ACK_MISSING_OR_LOST');

    nowMs += 60 * 1000;
    h.setHandler(async (events) => ({
      httpStatus: 200,
      results: events.map((ev) => ({
        eventId: ev.id,
        idempotencyKey: ev.idempotencyKey,
        status: 'DUPLICATE',
        serverRecordId: 'srv-rec-99',
        serverVersion: 1,
      })),
    }));
    const pDupAck = await h.coordinator.syncNow('recover_ack');
    expect(pDupAck.duplicateCount).toBe(1);
    expect((await h.db.readOnly((tx) => tx.getOutboxEventById(evTimeout.event.id)))?.status).toBe(
      'SYNCED'
    );

    // 5. HTTP 422 permanently rejects validation without infinite retry loop
    await h.outboxRepo.saveLocalAndEnqueue(FARMER_APPROVED, {
      aggregateType: 'CLIENT_NOTE',
      aggregateId: 'agg-422',
      operationType: 'CREATE',
      idempotencyKey: 'idem-422',
      entityData: { status: 'TEST_422', note: 'trigger server validation rejection' },
    });
    h.setHandler(async () => ({
      httpStatus: 422,
      errorCode: 'INVALID_MILK_UNIT',
      errorMessage: 'Validation rejected',
    }));
    await h.coordinator.syncNow('test_422');
    const batchesBeforeSecondPass = h.sentBatches.length;
    const secondPass422 = await h.coordinator.syncNow('should_not_retry_422');
    expect(secondPass422.reason).toBe('QUEUE_EMPTY');
    expect(h.sentBatches.length).toBe(batchesBeforeSecondPass);

    // 6. HTTP 403 does NOT bypass authorization and records diagnosable conflict
    await h.outboxRepo.saveLocalAndEnqueue(FARMER_APPROVED, {
      aggregateType: 'CLIENT_NOTE',
      aggregateId: 'agg-403',
      operationType: 'UPDATE',
      idempotencyKey: 'idem-403',
      entityData: { note: 'forbidden' },
    });
    h.setHandler(async () => ({
      httpStatus: 403,
      errorCode: 'CENTER_ACCESS_REVOKED',
      errorMessage: 'Forbidden',
    }));
    await h.coordinator.syncNow('test_403');
    expect(h.statusService.getSnapshot().rejectedAuthCount).toBe(1);

    h.coordinator.destroy();
    await h.db.close();
  });

  it('handles 409 conflict on allowlisted plaintext draft cleanly, blocks plaintext MILK_COLLECTION, and guards sensitive LWW override when encrypted storage is present', async () => {
    // 1. Verify plaintext SQLite blocks MILK_COLLECTION writes while allowing safe operational checklist conflicts
    const h = setupHarness({ initialOnline: true });
    await h.db.initialize();
    await h.coordinator.setActiveContext(STAFF_CENTER_A, { autoSync: false });

    await expect(
      h.outboxRepo.saveLocalAndEnqueue(STAFF_CENTER_A, {
        aggregateType: 'MILK_COLLECTION',
        aggregateId: 'col-plaintext-blocked',
        operationType: 'UPDATE',
        expectedServerVersion: 1,
        idempotencyKey: 'idem-blocked-col',
        entityData: { liters: 18.5, fat: 4.4 },
      })
    ).rejects.toThrow('SECURITY_PLAINTEXT_ENTITY_DISALLOWED');

    await h.outboxRepo.saveLocalAndEnqueue(STAFF_CENTER_A, {
      aggregateType: 'STAFF_SHIFT_CHECKLIST_DRAFT',
      aggregateId: 'chk-1001',
      operationType: 'UPDATE',
      expectedServerVersion: 1,
      idempotencyKey: 'idem-chk-conflict',
      entityData: { shiftCode: 'MORNING', step: 1, valveSealed: false },
    });

    h.setHandler(async (events) => ({
      httpStatus: 409,
      results: [
        {
          eventId: events[0].id,
          idempotencyKey: events[0].idempotencyKey,
          status: 'CONFLICT',
          conflictType: 'STALE_VERSION',
          serverRecordId: 'srv-chk-1001',
          serverVersion: 2,
          serverSnapshot: { shiftCode: 'MORNING', step: 2, valveSealed: true, farmerName: 'SHOULD_REDACT' },
          errorCode: 'STALE_VERSION',
          errorMessage: 'Another terminal updated checklist chk-1001',
        },
      ],
    }));

    const res = await h.coordinator.syncNow('conflict_409_plaintext');
    expect(res.conflictCount).toBe(1);

    const conflicts = await h.conflictRepo.list(STAFF_CENTER_A);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].resolutionState).toBe('OPEN');
    const parsedSrvSnap = JSON.parse(conflicts[0].serverSnapshotJson!);
    expect(parsedSrvSnap.valveSealed).toBe(true);
    expect(parsedSrvSnap.farmerName).toBeUndefined(); // sanitized from conflict snapshot!

    await h.conflictRepo.resolveConflict(STAFF_CENTER_A, conflicts[0].id, 'ACCEPT_SERVER');
    const localAfter = await h.entityRepo.get<{ step: number; valveSealed: boolean }>(
      STAFF_CENTER_A,
      'STAFF_SHIFT_CHECKLIST_DRAFT',
      'chk-1001'
    );
    expect(localAfter?.data.valveSealed).toBe(true);

    h.coordinator.destroy();
    await h.db.close();

    // 2. When verified encrypted storage is used (`isEncryptedAtRest: true`), sensitive business entities
    //    enforce `REQUIRES_REVIEW` + `FORBIDDEN_AUTO_LWW_OVERRIDE` against silent last-write-wins.
    const encryptedDb = createNodeSqliteOfflineDb(':memory:');
    Object.defineProperty(encryptedDb, 'isEncryptedAtRest', { value: true });
    await encryptedDb.initialize();
    const encEntityRepo = new OfflineEntityRepository(encryptedDb);
    const encOutboxRepo = new OutboxRepository(encryptedDb);
    const encSyncMeta = new SyncMetadataRepository(encryptedDb);
    const encConflictRepo = new ConflictRepository(encryptedDb);
    const encConn = new ConnectivityMonitor({ initialOnline: true, attachPlatformListeners: false });
    const encStatus = new SyncStatusService(encOutboxRepo, encSyncMeta);
    const encCoord = new SyncCoordinator({
      db: encryptedDb,
      outboxRepo: encOutboxRepo,
      syncMetaRepo: encSyncMeta,
      conflictRepo: encConflictRepo,
      connectivity: encConn,
      statusService: encStatus,
      transport: {
        async sendBatch(events) {
          return {
            httpStatus: 409,
            results: [
              {
                eventId: events[0].id,
                idempotencyKey: events[0].idempotencyKey,
                status: 'CONFLICT',
                conflictType: 'STALE_VERSION',
                serverRecordId: 'srv-col-1001',
                serverVersion: 2,
                serverSnapshot: { liters: 19.0, unit: 'LITERS', fat: 4.5 },
              },
            ],
          };
        },
      },
    });
    await encCoord.setActiveContext(STAFF_CENTER_A, { autoSync: false });
    await encOutboxRepo.saveLocalAndEnqueue(STAFF_CENTER_A, {
      aggregateType: 'MILK_COLLECTION',
      aggregateId: 'col-1001',
      operationType: 'UPDATE',
      expectedServerVersion: 1,
      idempotencyKey: 'idem-col-enc-conflict',
      entityData: { liters: 18.5, unit: 'LITERS', fat: 4.4 },
    });
    await encCoord.syncNow('enc_conflict');
    const encConflicts = await encConflictRepo.list(STAFF_CENTER_A);
    expect(encConflicts).toHaveLength(1);
    expect(encConflicts[0].isSensitiveBusinessRecord).toBe(true);
    expect(encConflicts[0].resolutionState).toBe('REQUIRES_REVIEW');
    await expect(
      encConflictRepo.resolveConflict(STAFF_CENTER_A, encConflicts[0].id, 'KEEP_LOCAL_RETRY')
    ).rejects.toThrow('FORBIDDEN_AUTO_LWW_OVERRIDE');
    encCoord.destroy();
    await encryptedDb.close();
  });

  it('isolates Actor A vs Actor B, quarantines tampered Center/Device context, rejects Super Admin/Guest, and preserves queue on logout', async () => {
    const h = setupHarness({ initialOnline: true });
    await h.db.initialize();

    // Super Admin & Pending Farmer are strictly refused offline write context
    await expect(
      h.coordinator.setActiveContext({
        ...STAFF_CENTER_A,
        role: 'SUPER_ADMIN',
      })
    ).rejects.toThrow('INVALID_OFFLINE_CONTEXT');

    await expect(
      h.coordinator.setActiveContext({
        ...FARMER_APPROVED,
        registrationStatus: 'PENDING_APPROVAL',
      })
    ).rejects.toThrow('INVALID_OFFLINE_CONTEXT');

    // Actor A (Center A Staff) queues an offline event
    await h.outboxRepo.saveLocalAndEnqueue(STAFF_CENTER_A, {
      aggregateType: 'STAFF_SHIFT_CHECKLIST_DRAFT',
      aggregateId: 'shift-a-1',
      operationType: 'CREATE',
      idempotencyKey: 'staff-a-1',
      entityData: { checked: true },
    });

    // Actor B (Center B Staff) logs in and syncs -> Actor A event MUST NOT sync or expose to Actor B!
    await h.coordinator.setActiveContext(STAFF_CENTER_B, { autoSync: true });
    expect(h.sentBatches).toHaveLength(0);
    expect(h.statusService.getSnapshot().pendingCount).toBe(0);

    // Session switch where operator's center assignment moved from Center A to Center B MUST
    // quarantine the Center-A event instead of dispatching it under Center B or rewriting centerId!
    await h.coordinator.setActiveContext(
      {
        ...STAFF_CENTER_A,
        centerId: STAFF_CENTER_B.centerId,
        allowedCenterIds: [STAFF_CENTER_B.centerId!],
      },
      { autoSync: true }
    );
    expect(h.sentBatches).toHaveLength(0); // quarantined before dispatch!
    expect(h.statusService.getSnapshot().quarantinedCount).toBe(1);

    // Queue another valid event for Actor A, keep offline, then LOGOUT -> pending event MUST be preserved!
    h.connectivity.setOnline(false);
    await h.coordinator.setActiveContext(STAFF_CENTER_A, { autoSync: false });
    const validForLogout = await h.outboxRepo.saveLocalAndEnqueue(STAFF_CENTER_A, {
      aggregateType: 'CLIENT_NOTE',
      aggregateId: 'after-logout-note',
      operationType: 'CREATE',
      idempotencyKey: 'after-logout-key',
      entityData: { preserved: true },
    });

    await h.coordinator.setActiveContext(null); // Simulate Logout
    expect(h.statusService.getSnapshot().hasActiveContext).toBe(false);

    // Pending record MUST STILL EXIST intact in SQLite after logout
    const persistedAfterLogout = await h.outboxRepo.listForContext(STAFF_CENTER_A, ['PENDING']);
    expect(persistedAfterLogout.map((e) => e.id)).toContain(validForLogout.event.id);

    h.coordinator.destroy();
    await h.db.close();
  });

  it('clears activeContext and avoids repeated unhandled rejections when DB init fails with SQLCIPHER_UNAVAILABLE', async () => {
    const h = setupHarness({ initialOnline: true });
    const initSpy = jest
      .spyOn(h.db, 'initialize')
      .mockRejectedValueOnce(
        new Error(
          'SQLCIPHER_UNAVAILABLE: Active native SQLite binary does not report PRAGMA cipher_version; refusing unencrypted storage'
        )
      );

    await expect(
      h.coordinator.setActiveContext(STAFF_CENTER_A, { autoSync: true })
    ).rejects.toThrow('SQLCIPHER_UNAVAILABLE');

    const snap = h.statusService.getSnapshot();
    expect(snap.hasActiveContext).toBe(false);
    expect(snap.activeScope).toBeNull();
    expect(snap.syncState).toBe('ERROR');
    expect(snap.lastErrorCode).toBe('SQLCIPHER_UNAVAILABLE');

    // Subsequent reconnect & foreground events must NOT re-trigger DB init or throw unhandled rejections
    h.connectivity.setOnline(false);
    h.connectivity.setOnline(true);
    h.connectivity.emitForeground();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(initSpy).toHaveBeenCalledTimes(1);

    // Once DB init succeeds, activeContext recovers and clears prior init error
    initSpy.mockRestore();
    await h.coordinator.setActiveContext(STAFF_CENTER_A, { autoSync: false });
    const recovered = h.statusService.getSnapshot();
    expect(recovered.hasActiveContext).toBe(true);
    expect(recovered.lastErrorCode).toBeNull();
    expect(recovered.lastErrorMessage).toBeNull();

    h.coordinator.destroy();
    await h.db.close();
  });

  it('catches background syncNow failures triggered by reconnect or foreground without unhandled rejections', async () => {
    const h = setupHarness({ initialOnline: true });
    await h.coordinator.setActiveContext(STAFF_CENTER_A, { autoSync: false });

    const syncSpy = jest
      .spyOn(h.coordinator, 'syncNow')
      .mockRejectedValueOnce(new Error('OFFLINE_DB_ROTATION_IN_PROGRESS: Busy'));

    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      h.connectivity.emitForeground();
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      process.off('unhandledRejection', onUnhandled);
      syncSpy.mockRestore();
    }

    expect(unhandled).toHaveLength(0);
    expect(h.statusService.getSnapshot().syncState).toBe('ERROR');
    expect(h.statusService.getSnapshot().lastErrorCode).toBe('OFFLINE_DB_ROTATION_IN_PROGRESS');

    h.coordinator.destroy();
    await h.db.close();
  });
});
