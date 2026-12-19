import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  BaseSqliteStorageAdapter,
} from '../offline/adapters/BaseSqliteStorageAdapter';
import { ConflictRepository } from '../offline/ConflictRepository';
import { ConnectivityMonitor } from '../offline/ConnectivityMonitor';
import { OfflineBusinessOperations } from '../offline/OfflineBusinessOperations';
import { OfflineDatabase } from '../offline/OfflineDatabase';
import {
  OFFLINE_ENTITY_POLICY_MATRIX,
  assertOfflineEntityPolicy,
  getOfflineEntityPolicy,
} from '../offline/offlineDataPolicy';
import { OfflineEntityRepository } from '../offline/OfflineEntityRepository';
import { OutboxRepository } from '../offline/OutboxRepository';
import {
  SyncCoordinator,
  type OutboxSyncTransport,
  type OutboxSyncTransportResponse,
} from '../offline/SyncCoordinator';
import { SyncMetadataRepository } from '../offline/SyncMetadataRepository';
import { SyncStatusService } from '../offline/SyncStatusService';
import type { OfflineActorContext, OutboxEventRecord } from '../offline/types';
import { NodeSqliteDriver } from './helpers/nodeSqliteTestDriver';

const STAFF_TENANT_A: OfflineActorContext = {
  organizationId: '11111111-1111-4111-8111-111111111111',
  dairyId: '11111111-1111-4111-8111-111111111111',
  centerId: '22222222-2222-4222-8222-222222222222',
  actorType: 'STAFF',
  actorId: '33333333-3333-4333-8333-333333333333',
  deviceId: 'android-device-d4-01',
  role: 'COLLECTION_OPERATOR',
  sessionEpoch: 1,
};

const STAFF_TENANT_B: OfflineActorContext = {
  organizationId: '99999999-9999-4999-8999-999999999999',
  dairyId: '99999999-9999-4999-8999-999999999999',
  centerId: '88888888-8888-4888-8888-888888888888',
  actorType: 'STAFF',
  actorId: '77777777-7777-4777-8777-777777777777',
  deviceId: 'android-device-d4-02',
  role: 'COLLECTION_OPERATOR',
  sessionEpoch: 1,
};

function createEncryptedOfflineDb(filePath = ':memory:'): {
  db: OfflineDatabase;
  adapter: BaseSqliteStorageAdapter;
} {
  const adapter = new BaseSqliteStorageAdapter(new NodeSqliteDriver(filePath), {
    kind: 'node-sqlite',
    storageName: filePath,
  });
  Object.defineProperty(adapter, 'isEncryptedAtRest', { value: true });
  Object.defineProperty(adapter, 'strictNonSensitiveAllowlistEnforced', { value: false });
  return { db: new OfflineDatabase(adapter), adapter };
}

describe('D4 — Complete 5-Tier Offline Entity Policy, Restart Persistence, Conflict Review & Auth Recovery', () => {
  it('defines explicit policy tiers for all 14+ offline business and operational entities', () => {
    expect(getOfflineEntityPolicy('BIOMETRIC_DATA')?.tier).toBe('PROHIBITED_LOCAL_PERSISTENCE');
    expect(getOfflineEntityPolicy('BILL_PAYMENT')?.tier).toBe('ONLINE_ONLY');
    expect(getOfflineEntityPolicy('PAYMENT')?.tier).toBe('ONLINE_ONLY');
    expect(getOfflineEntityPolicy('BULK_DISPATCH')?.tier).toBe('ONLINE_ONLY');
    expect(getOfflineEntityPolicy('CUSTOMER_PROFILE')?.tier).toBe('LIMITED_MINIMIZED_CACHE');
    expect(getOfflineEntityPolicy('RATE_CHART')?.tier).toBe('SAFE_ENCRYPTED_STORAGE');
    expect(getOfflineEntityPolicy('MILK_COLLECTION')?.tier).toBe('PROVISIONAL_OFFLINE_WRITE');
    expect(getOfflineEntityPolicy('RETAIL_SALE')?.tier).toBe('PROVISIONAL_OFFLINE_WRITE');
    expect(Object.keys(OFFLINE_ENTITY_POLICY_MATRIX).length).toBeGreaterThanOrEqual(15);

    // Unencrypted storage cannot persist minimized customer snapshots or provisional collections
    expect(() =>
      assertOfflineEntityPolicy({
        entityType: 'MILK_COLLECTION',
        operation: 'WRITE_PROVISIONAL',
        isEncryptedAtRest: false,
        payload: { measurementUnit: 'KG' },
      })
    ).toThrow('SECURITY_ENCRYPTION_REQUIRED');

    // BIOMETRIC_DATA stays blocked even with verified encryption
    expect(() =>
      assertOfflineEntityPolicy({
        entityType: 'BIOMETRIC_DATA',
        operation: 'WRITE_PROVISIONAL',
        isEncryptedAtRest: true,
        payload: { embedding: [0.1, 0.2] },
      })
    ).toThrow('SECURITY_BIOMETRIC_LOCAL_PERSISTENCE_PROHIBITED');
  });

  it('caches minimized customers (24h expiry) and rate charts, while blocking UPI/external confirmation and online-only ops', async () => {
    const { db } = createEncryptedOfflineDb(':memory:');
    await db.initialize();
    const ops = new OfflineBusinessOperations(
      db,
      new OfflineEntityRepository(db),
      new OutboxRepository(db),
      new ConflictRepository(db)
    );

    const saved = await ops.cacheMinimizedCustomerSelection(STAFF_TENANT_A, {
      id: 'cust-01',
      farmerCode: 'F101',
      fullName: 'Ramesh Kulkarni',
      centerId: STAFF_TENANT_A.centerId!,
      status: 'APPROVED',
    });
    const parsedSaved = JSON.parse(saved.dataJson);
    expect(parsedSaved.maskedDisplayName).toBe('Ramesh K.');
    expect(parsedSaved.phoneNumber).toBeUndefined();

    const activeList = await ops.listValidCachedCustomers(STAFF_TENANT_A, Date.now());
    expect(activeList).toHaveLength(1);
    const expiredList = await ops.listValidCachedCustomers(
      STAFF_TENANT_A,
      Date.now() + 26 * 3600 * 1000
    );
    expect(expiredList).toHaveLength(0);

    await ops.cacheRateChartSnapshot(STAFF_TENANT_A, {
      chartId: 'rc-cow-kg',
      centerId: STAFF_TENANT_A.centerId!,
      milkCategory: 'COW',
      measurementUnit: 'KG',
      versionNumber: 4,
      baseRate: 42.5,
      effectiveFrom: '2026-03-01',
    });

    // Reject offline UPI/externally confirmed payment claim
    await expect(
      ops.enqueueProvisionalCashOrCreditRetailSale(STAFF_TENANT_A, {
        centerId: STAFF_TENANT_A.centerId!,
        milkCategory: 'COW',
        measurementUnit: 'LITERS',
        quantity: 2,
        unitRate: 60,
        paymentMode: 'CASH',
        businessDate: '2026-03-15',
        externallyConfirmed: true,
      })
    ).rejects.toThrow('OFFLINE_EXTERNAL_PAYMENT_CONFIRMATION_PROHIBITED');

    // Reject ONLINE_ONLY and PROHIBITED_LOCAL_PERSISTENCE entities
    await expect(
      ops.attemptBlockedOnlineOnlyOrProhibitedEntity(STAFF_TENANT_A, 'BILL_PAYMENT', { amount: 500 })
    ).rejects.toThrow('OFFLINE_ONLINE_ONLY_ENTITY_BLOCKED');
    await expect(
      ops.attemptBlockedOnlineOnlyOrProhibitedEntity(STAFF_TENANT_A, 'BIOMETRIC_DATA', {
        vector: [1, 2],
      })
    ).rejects.toThrow('SECURITY_BIOMETRIC_LOCAL_PERSISTENCE_PROHIBITED');

    await db.close();
  });

  it('survives disk SQLite app restart during airplane mode, handles retries/conflicts/auth-pause, and isolates tenants', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfarm-d4-offline-'));
    const sqlitePath = path.join(tmpDir, 'd4_provisional.sqlite');
    let db1: OfflineDatabase | null = null;
    let db2: OfflineDatabase | null = null;
    let coordinator2: SyncCoordinator | null = null;

    try {
      // 1. Offline capture before app kill / restart
      db1 = createEncryptedOfflineDb(sqlitePath).db;
      await db1.initialize();
      const ops1 = new OfflineBusinessOperations(
        db1,
        new OfflineEntityRepository(db1),
        new OutboxRepository(db1),
        new ConflictRepository(db1)
      );

      const colRecord = await ops1.enqueueProvisionalMilkCollection(STAFF_TENANT_A, {
        customerId: 'cust-101',
        centerId: STAFF_TENANT_A.centerId!,
        milkCategory: 'BUFFALO',
        measurementUnit: 'KG',
        netWeight: 12.4,
        fatPercentage: 6.5,
        snfPercentage: 9.0,
        rateChartVersion: 4,
        appliedRatePerUnit: 58.2,
        businessDate: '2026-03-15',
        shiftType: 'MORNING',
      });
      expect(colRecord.event.status).toBe('PENDING');

      const saleRecord = await ops1.enqueueProvisionalCashOrCreditRetailSale(STAFF_TENANT_A, {
        centerId: STAFF_TENANT_A.centerId!,
        milkCategory: 'COW',
        measurementUnit: 'LITERS',
        quantity: 3,
        unitRate: 58,
        paymentMode: 'CASH',
        businessDate: '2026-03-15',
      });
      expect(saleRecord.event.idempotencyKey).toMatch(/^PROV-RMS:/);

      // Simulate app termination before connectivity returns
      await db1.close();
      db1 = null;

      // 2. Reopen SQLite file after restart and drive retry -> 401 pause -> conflict -> manual review
      const opened2 = createEncryptedOfflineDb(sqlitePath);
      db2 = opened2.db;
      await db2.initialize();
      const entityRepo2 = new OfflineEntityRepository(db2);
      const outboxRepo2 = new OutboxRepository(db2);
      const syncMeta2 = new SyncMetadataRepository(db2);
      const conflictRepo2 = new ConflictRepository(db2);
      const connectivity2 = new ConnectivityMonitor({ initialOnline: true, attachPlatformListeners: false });
      const status2 = new SyncStatusService(outboxRepo2, syncMeta2);

      // Tenant B must not see Tenant A's pending records
      expect(await outboxRepo2.listForContext(STAFF_TENANT_B)).toHaveLength(0);

      let attempt = 0;
      const transport: OutboxSyncTransport = {
        async sendBatch(events: OutboxEventRecord[]): Promise<OutboxSyncTransportResponse> {
          attempt += 1;
          if (attempt === 1) {
            return { httpStatus: 503, results: [] }; // transient timeout/503 -> RETRY_SCHEDULED
          }
          if (attempt === 2) {
            return { httpStatus: 401, results: [] }; // expired session -> PAUSED_AUTH
          }
          return {
            httpStatus: 207,
            results: events.map((ev) =>
              ev.aggregateType === 'MILK_COLLECTION'
                ? {
                    eventId: ev.id,
                    idempotencyKey: ev.idempotencyKey,
                    status: 'CONFLICT',
                    conflictType: 'RATE_OR_MEASUREMENT_CHANGED',
                    serverVersion: 2,
                    serverSnapshot: { serverMeasurementUnit: 'LITERS' },
                    errorCode: 'RATE_OR_MEASUREMENT_CHANGED',
                  }
                : {
                    eventId: ev.id,
                    idempotencyKey: ev.idempotencyKey,
                    status: 'APPLIED',
                    serverRecordId: `srv-${ev.aggregateId}`,
                    serverVersion: 1,
                    serverSnapshot: JSON.parse(ev.payloadJson),
                  }
            ),
          };
        },
      };

      coordinator2 = new SyncCoordinator(
        {
          db: db2,
          outboxRepo: outboxRepo2,
          syncMetaRepo: syncMeta2,
          conflictRepo: conflictRepo2,
          connectivity: connectivity2,
          statusService: status2,
          transport,
        },
        { batchSize: 10, initialRetryDelayMs: 5, autoAttachConnectivityListener: false }
      );
      const ops2 = new OfflineBusinessOperations(db2, entityRepo2, outboxRepo2, conflictRepo2, coordinator2);
      await coordinator2.setActiveContext(STAFF_TENANT_A, { autoSync: false });

      // Attempt 1: 503 -> retries scheduled without dropping events
      const r1 = await coordinator2.syncNow('reconnect_503');
      expect(r1.retriedCount).toBe(2);

      // Move next_retry_at into past so test doesn't wait
      await (opened2.adapter as unknown as { driver: NodeSqliteDriver }).driver.run(
        `UPDATE outbox_events SET next_retry_at = '2020-01-01T00:00:00.000Z';`
      );

      // Attempt 2: 401 -> auth pause preserves pending queue
      const r2 = await coordinator2.syncNow('expired_jwt_401');
      expect(r2.pausedForAuth).toBe(true);
      await ops2.handleSessionTerminationOrDeviceRevoked('DEVICE_REVOKED');
      expect(await outboxRepo2.listForContext(STAFF_TENANT_A)).toHaveLength(2);

      // Re-bind context and resume auth after re-login
      await coordinator2.setActiveContext(STAFF_TENANT_A, { autoSync: false });
      await coordinator2.resumeAfterAuth(false);
      const r3 = await coordinator2.syncNow('relogin_sync');
      expect(r3.syncedCount).toBe(1); // retail sale synced
      expect(r3.conflictCount).toBe(1); // milk collection unit drift conflict

      const conflicts = await conflictRepo2.list(STAFF_TENANT_A);
      expect(conflicts).toHaveLength(1);
      expect(conflicts[0].resolutionState).toBe('REQUIRES_REVIEW');

      // Automatic LWW overwrite blocked without explicit human confirmation
      await expect(
        ops2.resolveConflictManualReview(STAFF_TENANT_A, conflicts[0].id, 'KEEP_LOCAL_REQUEUE', false)
      ).rejects.toThrow('FORBIDDEN_AUTO_LWW_OVERRIDE');

      // Accepting server snapshot resolves cleanly
      const resolved = await ops2.resolveConflictManualReview(
        STAFF_TENANT_A,
        conflicts[0].id,
        'ACCEPT_SERVER_SNAPSHOT'
      );
      expect(resolved.resolutionState).toBe('ACCEPT_SERVER');
    } finally {
      coordinator2?.destroy();
      if (db1) await db1.close().catch(() => undefined);
      if (db2) await db2.close().catch(() => undefined);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
