import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_SYNCED_RETENTION_MS,
  LEGACY_COLLECTION_PWA_DB_NAME,
  OFFLINE_INDEXEDDB_NAME,
  OFFLINE_SCHEMA_VERSION,
  OfflineEntityRepository,
  OutboxRepository,
  SyncMetadataRepository,
  assertNoSensitiveCredentialsInPayload,
  type OfflineActorContext,
} from '../offline';
import { createNodeSqliteOfflineDb } from './helpers/nodeSqliteTestDriver';

const FARMER_CONTEXT: OfflineActorContext = {
  actorType: 'CUSTOMER',
  actorId: 'cust-11111111-1111-4111-8111-111111111111',
  organizationId: 'org-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  dairyId: 'org-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  centerId: 'ctr-11111111-1111-4111-8111-111111111111',
  allowedCenterIds: ['ctr-11111111-1111-4111-8111-111111111111'],
  deviceId: 'dev-farmer-01',
  role: 'FARMER_CUSTOMER',
  registrationStatus: 'APPROVED',
};

const OTHER_FARMER_CONTEXT: OfflineActorContext = {
  actorType: 'CUSTOMER',
  actorId: 'cust-22222222-2222-4222-8222-222222222222',
  organizationId: FARMER_CONTEXT.organizationId,
  dairyId: FARMER_CONTEXT.organizationId,
  centerId: FARMER_CONTEXT.centerId,
  allowedCenterIds: [FARMER_CONTEXT.centerId!],
  deviceId: 'dev-farmer-02',
  role: 'FARMER_CUSTOMER',
  registrationStatus: 'APPROVED',
};

describe('Phase 5 Gate 5.1 & 5.2: Real SQLite Storage, Migrations & Transactional Outbox', () => {
  it('applies versioned local schema migration honestly and isolates IndexedDB from Collection PWA v4', async () => {
    const db = createNodeSqliteOfflineDb(':memory:');
    await db.initialize();

    expect(db.kind).toBe('node-sqlite');
    expect(db.isEncryptedAtRest).toBe(false);
    expect(OFFLINE_INDEXEDDB_NAME).toBe('ddfarm_customer_offline_v1');
    expect(OFFLINE_INDEXEDDB_NAME).not.toBe(LEGACY_COLLECTION_PWA_DB_NAME);

    // Check legacy Collection PWA constants file remains intact at schema version 4
    const pwaConstantsPath = path.resolve(
      __dirname,
      '../../../dfarm-collection-app/src/config/pwa-constants.ts'
    );
    const pwaSource = fs.readFileSync(pwaConstantsPath, 'utf8');
    expect(pwaSource).toContain("DFARM_INDEXEDDB_NAME = 'dfarm_collection_local_db'");
    expect(pwaSource).toContain('DFARM_INDEXEDDB_SCHEMA_VERSION = 4');

    const migrations = await db.readOnly((tx) => tx.listAppliedMigrations());
    expect(migrations).toHaveLength(1);
    expect(migrations[0].version).toBe(OFFLINE_SCHEMA_VERSION);
    expect(migrations[0].checksum).toBe('ddfarm-offline-sqlite-v1-001');

    await db.close();
  });

  it('saves offline mutations atomically and preserves data across disk DB close and reopen (restart)', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddfarm-p5-sqlite-'));
    const dbPath = path.join(tempDir, 'customer-offline.sqlite');

    try {
      // Session 1: Save while offline
      const db1 = createNodeSqliteOfflineDb(dbPath);
      const outbox1 = new OutboxRepository(db1);
      const entities1 = new OfflineEntityRepository(db1);
      const syncMeta1 = new SyncMetadataRepository(db1);

      const saved = await outbox1.saveLocalAndEnqueue(FARMER_CONTEXT, {
        aggregateType: 'CLIENT_NOTE',
        aggregateId: 'note-restart-1',
        operationType: 'CREATE',
        idempotencyKey: 'idem-restart-1',
        entityData: { title: 'Morning Chiller Check', tagCode: 'CHILLER_OK', celsius: 4.2 },
      });

      await syncMeta1.upsert(FARMER_CONTEXT, {
        cursor: 'cursor-1',
        deviceSyncStatus: 'OFFLINE',
        lastConnectivityState: 'offline',
      });

      expect(saved.deduplicated).toBe(false);
      expect(saved.event.status).toBe('PENDING');
      expect(saved.event.sequenceNumber).toBe(1);
      expect(saved.entity.syncStatus).toBe('DIRTY_LOCAL');
      await db1.close();

      // Session 2: Simulate cold restart reopening the exact same SQLite file
      const db2 = createNodeSqliteOfflineDb(dbPath);
      await db2.initialize();

      const outbox2 = new OutboxRepository(db2);
      const entities2 = new OfflineEntityRepository(db2);
      const syncMeta2 = new SyncMetadataRepository(db2);

      // Reopening MUST NOT re-apply or clear schema/data
      const migrationsAfterReopen = await db2.readOnly((tx) => tx.listAppliedMigrations());
      expect(migrationsAfterReopen).toHaveLength(1);

      const restoredEntity = await entities2.get<{
        title: string;
        tagCode: string;
        celsius: number;
      }>(
        FARMER_CONTEXT,
        'CLIENT_NOTE',
        'note-restart-1'
      );
      expect(restoredEntity).not.toBeNull();
      expect(restoredEntity?.data.title).toBe('Morning Chiller Check');
      expect(restoredEntity?.data.tagCode).toBe('CHILLER_OK');
      expect(restoredEntity?.data.celsius).toBe(4.2);

      const restoredEvents = await outbox2.listForContext(FARMER_CONTEXT);
      expect(restoredEvents).toHaveLength(1);
      expect(restoredEvents[0].idempotencyKey).toBe('idem-restart-1');
      expect(restoredEvents[0].status).toBe('PENDING');

      const restoredMeta = await syncMeta2.get(FARMER_CONTEXT);
      expect(restoredMeta?.cursor).toBe('cursor-1');
      expect(restoredMeta?.deviceSyncStatus).toBe('OFFLINE');

      // Verify entity & outbox are isolated from another farmer in the same SQLite DB
      const leakedToOther = await outbox2.listForContext(OTHER_FARMER_CONTEXT);
      expect(leakedToOther).toHaveLength(0);

      await db2.close();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('rolls back BOTH local entity and outbox event atomically when transaction fails mid-flight', async () => {
    const db = createNodeSqliteOfflineDb(':memory:');
    const outbox = new OutboxRepository(db);
    const entities = new OfflineEntityRepository(db);

    await expect(
      outbox.saveLocalAndEnqueue(FARMER_CONTEXT, {
        aggregateType: 'CLIENT_NOTE',
        aggregateId: 'note-rollback-1',
        operationType: 'CREATE',
        idempotencyKey: 'idem-rollback-1',
        entityData: { title: 'Should Rollback' },
        afterLocalSaveHook: () => {
          throw new Error('SIMULATED_DISK_OR_CONSTRAINT_FAILURE');
        },
      })
    ).rejects.toThrow('SIMULATED_DISK_OR_CONSTRAINT_FAILURE');

    // Verify NEITHER entity NOR outbox event was committed
    expect(
      await entities.get(FARMER_CONTEXT, 'CLIENT_NOTE', 'note-rollback-1')
    ).toBeNull();
    expect(await outbox.listForContext(FARMER_CONTEXT)).toHaveLength(0);

    await db.close();
  });

  it('deduplicates repeated enqueue with identical idempotencyKey and rejects key reuse with mismatched payload', async () => {
    const db = createNodeSqliteOfflineDb(':memory:');
    const outbox = new OutboxRepository(db);

    const first = await outbox.saveLocalAndEnqueue(FARMER_CONTEXT, {
      aggregateType: 'CLIENT_NOTE',
      aggregateId: 'note-idem-1',
      operationType: 'CREATE',
      idempotencyKey: 'idem-same-key',
      entityData: { text: 'First save', value: 10 },
    });
    expect(first.deduplicated).toBe(false);

    const duplicate = await outbox.saveLocalAndEnqueue(FARMER_CONTEXT, {
      aggregateType: 'CLIENT_NOTE',
      aggregateId: 'note-idem-1',
      operationType: 'CREATE',
      idempotencyKey: 'idem-same-key',
      entityData: { value: 10, text: 'First save' }, // canonical JSON matches regardless of key order
    });
    expect(duplicate.deduplicated).toBe(true);
    expect(duplicate.event.id).toBe(first.event.id);
    expect(await outbox.listForContext(FARMER_CONTEXT)).toHaveLength(1);

    await expect(
      outbox.saveLocalAndEnqueue(FARMER_CONTEXT, {
        aggregateType: 'CLIENT_NOTE',
        aggregateId: 'note-idem-1',
        operationType: 'UPDATE',
        idempotencyKey: 'idem-same-key',
        entityData: { text: 'Different payload with stolen key', value: 999 },
      })
    ).rejects.toThrow('IDEMPOTENCY_KEY_REUSE_CONFLICT');

    await db.close();
  });

  it('enforces strict per-aggregate FIFO ordering and crash recovery of interrupted SYNCING events', async () => {
    const db = createNodeSqliteOfflineDb(':memory:');
    const outbox = new OutboxRepository(db);

    const e1 = await outbox.saveLocalAndEnqueue(FARMER_CONTEXT, {
      aggregateType: 'CLIENT_NOTE',
      aggregateId: 'agg-ordered-1',
      operationType: 'CREATE',
      idempotencyKey: 'ord-1',
      entityData: { step: 1 },
    });
    const e2 = await outbox.saveLocalAndEnqueue(FARMER_CONTEXT, {
      aggregateType: 'CLIENT_NOTE',
      aggregateId: 'agg-ordered-1',
      operationType: 'UPDATE',
      idempotencyKey: 'ord-2',
      entityData: { step: 2 },
    });
    const otherAgg = await outbox.saveLocalAndEnqueue(FARMER_CONTEXT, {
      aggregateType: 'CLIENT_NOTE',
      aggregateId: 'agg-ordered-2',
      operationType: 'CREATE',
      idempotencyKey: 'ord-other',
      entityData: { step: 1 },
    });

    expect(e1.event.sequenceNumber).toBe(1);
    expect(e2.event.sequenceNumber).toBe(2);

    // First batch claim MUST pick agg-ordered-1#seq1 and agg-ordered-2#seq1 ONLY (never leapfrog #seq2!)
    const claim1 = await outbox.claimDispatchableBatch(FARMER_CONTEXT, { batchSize: 10 });
    expect(claim1.claimed.map((e) => e.id)).toEqual([e1.event.id, otherAgg.event.id]);
    expect(claim1.claimed.every((e) => e.status === 'SYNCING')).toBe(true);

    // While #seq1 is still SYNCING (or interrupted), #seq2 MUST NOT be claimed
    const claimWhileInFlight = await outbox.claimDispatchableBatch(FARMER_CONTEXT, {
      batchSize: 10,
    });
    expect(claimWhileInFlight.claimed).toHaveLength(0);

    // Simulate process restart crash recovery -> SYNCING events reset to PENDING without data loss
    const recoveredCount = await outbox.recoverInterruptedSyncEvents(FARMER_CONTEXT);
    expect(recoveredCount).toBe(2);

    const afterRecover = await outbox.listForContext(FARMER_CONTEXT);
    expect(afterRecover.every((e) => e.status === 'PENDING')).toBe(true);

    await db.close();
  });

  it('refuses to persist OTPs, passwords, tokens, or deviceCredential inside SQLite tables', async () => {
    const db = createNodeSqliteOfflineDb(':memory:');
    const outbox = new OutboxRepository(db);

    expect(() => assertNoSensitiveCredentialsInPayload({ nested: { otp: '123456' } })).toThrow(
      'SECURITY_FORBIDDEN_LOCAL_SECRET'
    );

    await expect(
      outbox.saveLocalAndEnqueue(FARMER_CONTEXT, {
        aggregateType: 'CLIENT_NOTE',
        aggregateId: 'bad-secret-1',
        operationType: 'CREATE',
        idempotencyKey: 'bad-secret-key',
        entityData: { note: 'leak', refreshToken: 'rt-secret-token' },
      })
    ).rejects.toThrow('SECURITY_FORBIDDEN_LOCAL_SECRET');

    expect(await outbox.listForContext(FARMER_CONTEXT)).toHaveLength(0);
    await db.close();
  });

  it('enforces explicit plaintext allowlist when isEncryptedAtRest is false and rejects PII, milk, balances, payments, and free-text PII patterns', async () => {
    const db = createNodeSqliteOfflineDb(':memory:');
    await db.initialize();
    const outbox = new OutboxRepository(db);
    const entities = new OfflineEntityRepository(db);

    expect(db.isEncryptedAtRest).toBe(false);

    // 1. Sensitive business & personal entities MUST be rejected in plaintext storage
    for (const disallowedType of [
      'MILK_COLLECTION',
      'FARMER_LEDGER',
      'PAYMENT',
      'ADVANCE',
      'CUSTOMER_PROFILE',
      'STAFF_PROFILE',
    ]) {
      await expect(
        outbox.saveLocalAndEnqueue(FARMER_CONTEXT, {
          aggregateType: disallowedType,
          aggregateId: `bad-${disallowedType}`,
          operationType: 'CREATE',
          idempotencyKey: `idem-${disallowedType}`,
          entityData: { title: 'Blocked entity' },
        })
      ).rejects.toThrow('SECURITY_PLAINTEXT_ENTITY_DISALLOWED');

      await expect(
        db.withTransaction((tx) =>
          entities.saveCleanSnapshotInTx(tx, FARMER_CONTEXT, {
            entityType: disallowedType,
            entityId: `snap-${disallowedType}`,
            data: { note: 'blocked snapshot' },
            serverVersion: 1,
          })
        )
      ).rejects.toThrow('SECURITY_PLAINTEXT_ENTITY_DISALLOWED');
    }

    // 2. PII & financial keys MUST be rejected even inside allowlisted CLIENT_NOTE / FARMER_DRAFT_NOTE
    for (const sensitivePayload of [
      { farmerName: 'Ramesh' },
      { phoneNumber: '9876543210' },
      { balance: 1500 },
      { advanceAmount: 500 },
      { paymentAmount: 900 },
      { liters: 12.5, fat: 4.5 },
      { unlistedArbitraryField: 'anything' },
    ]) {
      await expect(
        outbox.saveLocalAndEnqueue(FARMER_CONTEXT, {
          aggregateType: 'FARMER_DRAFT_NOTE',
          aggregateId: 'pii-key-block',
          operationType: 'CREATE',
          idempotencyKey: `pii-${Math.random()}`,
          entityData: sensitivePayload,
        })
      ).rejects.toThrow(/SECURITY_PLAINTEXT_/);
    }

    // 3. Free-text PII/financial regex patterns inside allowlisted note fields MUST be rejected
    for (const piiText of [
      'Call farmer on +91 9876543210',
      'Send to ramesh@okicici',
      'Balance Rs 2500 pending',
      'Aadhaar 1234 5678 9012',
      'Mail user@example.com',
    ]) {
      await expect(
        outbox.saveLocalAndEnqueue(FARMER_CONTEXT, {
          aggregateType: 'CLIENT_NOTE',
          aggregateId: 'pii-regex-block',
          operationType: 'CREATE',
          idempotencyKey: `regex-${Math.random()}`,
          entityData: { note: piiText },
        })
      ).rejects.toThrow('SECURITY_PLAINTEXT_PII_PATTERN');
    }

    expect(await outbox.listForContext(FARMER_CONTEXT)).toHaveLength(0);
    await db.close();
  });

  it('preserves acknowledged events until retention expiry and never purges pending or rejected rows', async () => {
    const db = createNodeSqliteOfflineDb(':memory:');
    const outbox = new OutboxRepository(db);

    const ev1 = await outbox.saveLocalAndEnqueue(FARMER_CONTEXT, {
      aggregateType: 'CLIENT_NOTE',
      aggregateId: 'ret-1',
      operationType: 'CREATE',
      idempotencyKey: 'ret-key-1',
      entityData: { text: 'synced item' },
    });
    const ev2 = await outbox.saveLocalAndEnqueue(FARMER_CONTEXT, {
      aggregateType: 'CLIENT_NOTE',
      aggregateId: 'ret-2',
      operationType: 'CREATE',
      idempotencyKey: 'ret-key-2',
      entityData: { text: 'still pending' },
    });

    const t0 = Date.parse('2026-06-01T10:00:00.000Z');
    const retentionIso = new Date(t0 + DEFAULT_SYNCED_RETENTION_MS).toISOString();

    await db.withTransaction(async (tx) => {
      await outbox.markEventOutcomeInTx(tx, ev1.event.id, {
        status: 'SYNCED',
        acknowledgedAt: new Date(t0).toISOString(),
        retentionUntil: retentionIso,
      });
    });

    // Before retention expires: NOTHING is purged
    expect(
      await outbox.purgeExpiredSyncedEvents(
        FARMER_CONTEXT.organizationId,
        new Date(t0 + 60 * 1000).toISOString()
      )
    ).toBe(0);

    // After retention expires: ONLY synced item removed; pending item stays safe
    expect(
      await outbox.purgeExpiredSyncedEvents(
        FARMER_CONTEXT.organizationId,
        new Date(t0 + DEFAULT_SYNCED_RETENTION_MS + 1000).toISOString()
      )
    ).toBe(1);

    const remaining = await outbox.listForContext(FARMER_CONTEXT);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe(ev2.event.id);

    await db.close();
  });
});
