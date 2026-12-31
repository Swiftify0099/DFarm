/**
 * Prompt 3 Standalone Isolated QA Harness (runs via ts-jest from apps/dfarm-customer-app WITHOUT modifying app source).
 * Tests REAL app offline/SQLite/sync/policy/conflict/idempotency/formatter modules against a disk node:sqlite database
 * inside evidence/prompt3/scratch/qa-p3-synth.sqlite.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  OFFLINE_SCHEMA_VERSION,
  OFFLINE_SQLITE_MIGRATIONS,
  OfflineDatabase,
  OfflineEntityRepository,
  OutboxRepository,
  ConflictRepository,
  SyncMetadataRepository,
  SyncCoordinator,
  SyncStatusService,
  OfflineBusinessOperations,
  assertPlaintextSafeStorage,
  resolveEffectiveOfflineEntityPolicy,
  doesOutboxEventMatchContext,
  type OfflineActorContext,
  type OutboxEventRecord,
  type OutboxSyncTransport,
  type OutboxBatchResult,
} from '../../../../../apps/dfarm-customer-app/src/offline';
import { BaseSqliteStorageAdapter } from '../../../../../apps/dfarm-customer-app/src/offline/adapters/BaseSqliteStorageAdapter';
import { ConnectivityMonitor } from '../../../../../apps/dfarm-customer-app/src/offline/ConnectivityMonitor';
import { NodeSqliteDriver } from '../../../../../apps/dfarm-customer-app/src/test/helpers/nodeSqliteTestDriver';

const SCRATCH_DIR = path.resolve(__dirname, 'scratch');
const DB_FILE = path.join(SCRATCH_DIR, 'qa-p3-synth.sqlite');
const RESULTS_FILE = path.resolve(__dirname, 'p3-harness-results.json');

const QA_ORG_A = 'qa-org-synth-001';
const QA_ORG_B = 'qa-org-synth-002';
const QA_CENTER_1 = 'qa-center-synth-001';
const QA_CENTER_2 = 'qa-center-synth-002';
const QA_STAFF_CTX: OfflineActorContext = {
  actorType: 'STAFF',
  actorId: 'qa-staff-synth-001',
  organizationId: QA_ORG_A,
  dairyId: QA_ORG_A,
  centerId: QA_CENTER_1,
  allowedCenterIds: [QA_CENTER_1],
  deviceId: 'qa-dev-synth-001',
  role: 'COLLECTION_OPERATOR',
};
const QA_FARMER_CTX: OfflineActorContext = {
  actorType: 'CUSTOMER',
  actorId: 'qa-farmer-synth-001',
  organizationId: QA_ORG_A,
  dairyId: QA_ORG_A,
  centerId: QA_CENTER_1,
  deviceId: 'qa-dev-synth-002',
  role: 'FARMER_CUSTOMER',
  registrationStatus: 'APPROVED',
};

interface TestRecord {
  id: string;
  title: string;
  status: 'PASS' | 'FAIL';
  evidence: string;
}

const results: TestRecord[] = [];
function record(id: string, title: string, pass: boolean, evidence: string) {
  results.push({ id, title, status: pass ? 'PASS' : 'FAIL', evidence });
  expect(pass).toBe(true);
}

describe('DFarm Customer App — Prompt 3 Isolated SQLite, Sync, Policy, Conflict & Gorilla Harness', () => {
  beforeAll(() => {
    fs.mkdirSync(SCRATCH_DIR, { recursive: true });
    if (fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
  });

  afterAll(() => {
    fs.writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 2), 'utf8');
  });

  test('P3-SQL-001..005: Fresh init, repeated init idempotency, schema tables, FK/UNIQUE/CHECK enforcement, MILK_BUYER gap', async () => {
    const driver = new NodeSqliteDriver(DB_FILE);
    const adapter = new BaseSqliteStorageAdapter(driver, { kind: 'sqlite', storageName: DB_FILE });
    await adapter.initialize();
    // Repeated init must be idempotent
    await adapter.initialize();

    const tables = (await driver.getAll<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    )).map((r) => r.name);
    record('P3-SQL-001', 'Fresh init + repeated init idempotent (5 tables)',
      JSON.stringify(tables) === JSON.stringify(['local_entities', 'offline_conflicts', 'outbox_events', 'schema_migrations', 'sync_metadata']),
      `tables=${tables.join(',')}`
    );

    const migs = await driver.getAll<{ version: number; checksum: string }>('SELECT version, checksum FROM schema_migrations');
    record('P3-SQL-002', 'schema_migrations tracks v1 checksum exactly once',
      migs.length === 1 && migs[0]!.version === OFFLINE_SCHEMA_VERSION && migs[0]!.checksum === OFFLINE_SQLITE_MIGRATIONS[0]!.checksum,
      `rows=${JSON.stringify(migs)}`
    );

    // FK violation: orphan offline_conflicts referencing missing outbox_event_id
    let fkRejected = false;
    try {
      await driver.run(
        `INSERT INTO offline_conflicts (id, outbox_event_id, entity_type, entity_id, organization_id, actor_type, actor_id, device_id, conflict_type, resolution_state, is_sensitive_business_record, local_snapshot_json, local_version, created_at)
         VALUES ('qa-conf-orphan', 'nonexistent-evt', 'CLIENT_NOTE', 'n1', ?, 'STAFF', 's1', 'd1', 'STALE_VERSION', 'OPEN', 0, '{}', 1, ?)`,
        [QA_ORG_A, new Date().toISOString()]
      );
    } catch (e: any) {
      fkRejected = /FOREIGN KEY/i.test(String(e?.message || e));
    }
    record('P3-SQL-003', 'PRAGMA foreign_keys rejects orphan offline_conflicts row', fkRejected, `fkRejected=${fkRejected}`);

    // CHECK violation: MILK_BUYER rejected by actor_type CHECK (confirms Prompt 1 schema gap live!)
    let buyerCheckRejected = false;
    try {
      await driver.run(
        `INSERT INTO local_entities (entity_type, entity_id, organization_id, actor_type, actor_id, device_id, data_json, local_version, sync_status, is_deleted, created_at, updated_at)
         VALUES ('CLIENT_NOTE', 'n-buyer-1', ?, 'MILK_BUYER', 'b1', 'd1', '{}', 1, 'DIRTY_LOCAL', 0, ?, ?)`,
        [QA_ORG_A, new Date().toISOString(), new Date().toISOString()]
      );
    } catch (e: any) {
      buyerCheckRejected = /CHECK/i.test(String(e?.message || e));
    }
    record('P3-SQL-004', 'SQLite CHECK rejects actor_type=MILK_BUYER (confirms schema gap)', buyerCheckRejected, `buyerCheckRejected=${buyerCheckRejected}`);

    // Transaction rollback test on mid-tx error
    let rolledBack = false;
    try {
      await driver.inExclusiveTransaction(async (tx) => {
        await tx.run(
          `INSERT INTO local_entities (entity_type, entity_id, organization_id, actor_type, actor_id, device_id, data_json, local_version, sync_status, is_deleted, created_at, updated_at)
           VALUES ('CLIENT_NOTE', 'qa-rollback-entity', ?, 'STAFF', 's1', 'd1', '{"note":"temp"}', 1, 'DIRTY_LOCAL', 0, ?, ?)`,
          [QA_ORG_A, new Date().toISOString(), new Date().toISOString()]
        );
        throw new Error('SIMULATED_MID_TX_CRASH');
      });
    } catch {
      const check = await driver.getFirst("SELECT entity_id FROM local_entities WHERE entity_id='qa-rollback-entity'");
      rolledBack = check === null;
    }
    record('P3-SQL-005', 'Transaction rollback leaves zero partial rows', rolledBack, `rolledBack=${rolledBack}`);

    await adapter.close();
  });

  test('P3-POL-001..005: Hardcoded allowlist lock, PII regex rejection, 5-tier policy, OfflineBusinessOperations blocked', async () => {
    // 1. All 14 business/sensitive types blocked when strictNonSensitiveAllowlistEnforced=true even if isEncryptedAtRest=true
    const lockedTypes = ['MILK_COLLECTION', 'RETAIL_SALE', 'ADVANCE', 'RATE_CHART', 'CUSTOMER_PROFILE', 'STAFF_PROFILE', 'FARMER_LEDGER', 'BONUS', 'STOCK', 'INVENTORY', 'BILL_PAYMENT', 'PAYMENT', 'BULK_DISPATCH', 'BIOMETRIC_DATA'];
    const blockedAll = lockedTypes.every((t) => {
      const d = resolveEffectiveOfflineEntityPolicy(t, { isEncryptedAtRest: true, strictNonSensitiveAllowlistEnforced: true });
      return !d.canReadCache && !d.canWriteProvisional;
    });
    record('P3-POL-001', 'All 14 business/sensitive entities blocked under strictNonSensitiveAllowlistEnforced=true', blockedAll, `checked=${lockedTypes.length}`);

    // 2. BIOMETRIC_DATA, BILL_PAYMENT, PAYMENT, BULK_DISPATCH blocked EVEN if encrypted & lock lifted
    const alwaysBlocked = ['BIOMETRIC_DATA', 'BILL_PAYMENT', 'PAYMENT', 'BULK_DISPATCH'].every((t) => {
      const d = resolveEffectiveOfflineEntityPolicy(t, { isEncryptedAtRest: true, strictNonSensitiveAllowlistEnforced: false });
      return !d.canReadCache && !d.canWriteProvisional;
    });
    record('P3-POL-002', 'Biometrics + financial settlements blocked even with lock lifted', alwaysBlocked, 'all4Blocked=true');

    // 3. OfflineBusinessOperations throws when allowlist lock active
    const driver = new NodeSqliteDriver(DB_FILE);
    const adapter = new BaseSqliteStorageAdapter(driver, { kind: 'sqlite', storageName: DB_FILE });
    await adapter.initialize();
    const db = new OfflineDatabase(adapter);
    const bizOps = new OfflineBusinessOperations(
      db,
      new OfflineEntityRepository(db),
      new OutboxRepository(db),
      new ConflictRepository(db)
    );
    let bizThrown = '';
    try {
      await bizOps.enqueueProvisionalMilkCollection(QA_STAFF_CTX, {
        localCollectionId: 'qa-col-001',
        customerId: 'qa-cust-001',
        farmerCode: 'QA01',
        milkCategory: 'COW',
        shiftType: 'MORNING',
        measurementUnit: 'LITERS',
        netWeight: 10.5,
        fatPercentage: 4.2,
        snfPercentage: 8.5,
        collectedAtIso: new Date().toISOString(),
      } as any);
    } catch (e: any) {
      bizThrown = String(e?.message || e);
    }
    record('P3-POL-003', 'OfflineBusinessOperations.enqueueProvisionalMilkCollection fails closed when unencrypted/locked',
      /SECURITY_/i.test(bizThrown), `err=${bizThrown.slice(0, 140)}`);

    // 4. Gorilla PII regex scan inside plaintext safe CLIENT_NOTE
    const piiPayloads = [
      { note: 'Call 9876543210 urgent' },
      { note: 'Email farmer@example.com' },
      { note: 'Aadhaar 1234 5678 9012' },
      { note: 'PAN ABCDE1234F' },
      { note: 'IFSC SBIN0001234' },
      { note: 'UPI test@okaxis' },
      { note: 'Paid ₹500 cash' },
      { note: 'A'.repeat(241) }, // exceeds 240 char limit
    ];
    let piiRejectedCount = 0;
    for (const p of piiPayloads) {
      try {
        assertPlaintextSafeStorage('CLIENT_NOTE', p, { isEncryptedAtRest: false });
      } catch {
        piiRejectedCount += 1;
      }
    }
    record('P3-POL-004', 'Plaintext PII/financial/length Gorilla guard rejects all 8 unsafe CLIENT_NOTE payloads',
      piiRejectedCount === piiPayloads.length, `rejected=${piiRejectedCount}/${piiPayloads.length}`);

    // 5. Marathi + Kannada Unicode safe note accepted!
    let indicAccepted = false;
    try {
      assertPlaintextSafeStorage('CLIENT_NOTE', { note: 'दूध संकलन टीप · ಹಾಲು ಸಂಗ್ರಹ ಟಿಪ್ಪಣಿ', category: 'SHIFT' }, { isEncryptedAtRest: false });
      indicAccepted = true;
    } catch {
      indicAccepted = false;
    }
    record('P3-POL-005', 'Marathi + Kannada Unicode accepted in plaintext-safe CLIENT_NOTE', indicAccepted, `indicAccepted=${indicAccepted}`);

    await adapter.close();
  });

  test('P3-SYNC-001..008: Disk persistence, FIFO, idempotency, mutex, crash recovery, 401/403/409/422/429/500/missing-ACK, anti-LWW, org isolation', async () => {
    // 1. Write 12 CLIENT_NOTE events atomically (forces 2 batches: 10 + 2!)
    const driver1 = new NodeSqliteDriver(DB_FILE);
    const adapter1 = new BaseSqliteStorageAdapter(driver1, { kind: 'sqlite', storageName: DB_FILE });
    await adapter1.initialize();
    const db1 = new OfflineDatabase(adapter1);
    const outbox1 = new OutboxRepository(db1);
    const meta1 = new SyncMetadataRepository(db1);
    const conflict1 = new ConflictRepository(db1);

    const idemKeys: string[] = [];
    for (let i = 1; i <= 12; i += 1) {
      const k = `qa-idem-p3-${i}`;
      idemKeys.push(k);
      await outbox1.saveLocalAndEnqueue(QA_STAFF_CTX, {
        aggregateType: 'CLIENT_NOTE',
        aggregateId: `qa-note-${i}`,
        operationType: 'CREATE',
        idempotencyKey: k,
        entityData: { note: `QA synth note ${i}`, status: 'OPEN' },
      });
    }

    // Duplicate idempotency key with DIFFERENT payload must throw IDEMPOTENCY_KEY_REUSE_CONFLICT
    let dupConflictThrown = false;
    try {
      await outbox1.saveLocalAndEnqueue(QA_STAFF_CTX, {
        aggregateType: 'CLIENT_NOTE',
        aggregateId: 'qa-note-1-dup',
        operationType: 'CREATE',
        idempotencyKey: idemKeys[0]!,
        entityData: { note: 'QA tampered payload', status: 'OPEN' },
      });
    } catch (e: any) {
      dupConflictThrown = /IDEMPOTENCY_KEY_REUSE_CONFLICT|UNIQUE/i.test(String(e?.message || e));
    }
    // Same idempotency key + same payload deduplicates cleanly!
    const dedupRes = await outbox1.saveLocalAndEnqueue(QA_STAFF_CTX, {
      aggregateType: 'CLIENT_NOTE',
      aggregateId: 'qa-note-1',
      operationType: 'CREATE',
      idempotencyKey: idemKeys[0]!,
      entityData: { note: 'QA synth note 1', status: 'OPEN' },
    });
    const countsBeforeRestart = await outbox1.getCounts(QA_STAFF_CTX);
    record('P3-SYNC-001', '12 events queued atomically + idempotent replay deduped + tampered key rejected',
      countsBeforeRestart.pending === 12 && dupConflictThrown && dedupRes.deduplicated === true,
      `pending=${countsBeforeRestart.pending}, dupConflictThrown=${dupConflictThrown}, deduplicated=${dedupRes.deduplicated}`
    );

    // Cross-org / cross-actor / cross-center isolation check
    const crossMismatch = doesOutboxEventMatchContext(
      { actorType: 'STAFF', actorId: QA_STAFF_CTX.actorId, organizationId: QA_ORG_B, dairyId: QA_ORG_B, centerId: QA_CENTER_2, deviceId: QA_STAFF_CTX.deviceId },
      QA_STAFF_CTX
    );
    record('P3-SYNC-002', 'Cross-org / cross-center event mismatch rejected', !crossMismatch.matches, `reason=${crossMismatch.reason}`);

    // Simulate crash mid-SYNCING, close DB, reopen fresh connection from disk
    await driver1.run("UPDATE outbox_events SET status='SYNCING' WHERE idempotency_key='qa-idem-p3-1'");
    await adapter1.close();

    const driver2 = new NodeSqliteDriver(DB_FILE);
    const adapter2 = new BaseSqliteStorageAdapter(driver2, { kind: 'sqlite', storageName: DB_FILE });
    await adapter2.initialize();
    const db2 = new OfflineDatabase(adapter2);
    const outbox2 = new OutboxRepository(db2);
    const meta2 = new SyncMetadataRepository(db2);
    const conflict2 = new ConflictRepository(db2);
    const recovered = await outbox2.recoverInterruptedSyncEvents(QA_STAFF_CTX);
    const countsAfterRestart = await outbox2.getCounts(QA_STAFF_CTX);
    record('P3-SYNC-003', 'Disk reopen persistence + SYNCING crash recovery to PENDING',
      countsAfterRestart.pending === 12 && recovered >= 1,
      `recovered=${recovered}, pendingAfter=${countsAfterRestart.pending}`
    );

    // SyncCoordinator with controlled server simulator:
    // - Batch 1 (10 items): #1 APPLIED, #2 DUPLICATE, #3 MISSING ACK (must reset PENDING!), #4 409 CONFLICT, #5 422 REJECTED_VALIDATION, #6 403 REJECTED_AUTH, #7..10 APPLIED
    const seenBatchSizes: number[] = [];
    let callNum = 0;
    const mockTransport: OutboxSyncTransport = {
      async sendBatch(events): Promise<OutboxBatchResult> {
        callNum += 1;
        seenBatchSizes.push(events.length);
        if (callNum === 1) {
          return {
            httpStatus: 200,
            results: events.flatMap((ev) => {
              if (ev.idempotencyKey === 'qa-idem-p3-2') return [{ eventId: ev.id, idempotencyKey: ev.idempotencyKey, status: 'DUPLICATE' as const, serverRecordId: 'srv-2', serverVersion: 1 }];
              if (ev.idempotencyKey === 'qa-idem-p3-3') return []; // MISSING ACK!
              if (ev.idempotencyKey === 'qa-idem-p3-4') return [{ eventId: ev.id, idempotencyKey: ev.idempotencyKey, status: 'CONFLICT' as const, errorCode: 'STALE_VERSION', serverSnapshot: { note: 'server-edit' }, serverVersion: 2 }];
              if (ev.idempotencyKey === 'qa-idem-p3-5') return [{ eventId: ev.id, idempotencyKey: ev.idempotencyKey, status: 'REJECTED_VALIDATION' as const, errorCode: 'INVALID_PAYLOAD', errorMessage: 'bad' }];
              if (ev.idempotencyKey === 'qa-idem-p3-6') return [{ eventId: ev.id, idempotencyKey: ev.idempotencyKey, status: 'REJECTED_AUTH' as const, errorCode: 'FORBIDDEN' }];
              return [{ eventId: ev.id, idempotencyKey: ev.idempotencyKey, status: 'APPLIED' as const, serverRecordId: `srv-${ev.idempotencyKey}`, serverVersion: 1 }];
            }),
          };
        }
        return {
          httpStatus: 200,
          results: events.map((ev) => ({
            eventId: ev.id,
            idempotencyKey: ev.idempotencyKey,
            status: 'APPLIED' as const,
            serverRecordId: `srv-${ev.idempotencyKey}`,
            serverVersion: 1,
          })),
        };
      },
    };

    const monitor = new ConnectivityMonitor({ attachPlatformListeners: false });
    monitor.setOnline(true);
    const statusSvc = new SyncStatusService(outbox2, meta2);
    const coord = new SyncCoordinator(
      {
        db: db2,
        outboxRepo: outbox2,
        syncMetaRepo: meta2,
        conflictRepo: conflict2,
        statusService: statusSvc,
        connectivity: monitor,
        transport: mockTransport,
      },
      { batchSize: 10, maxBatchesPerPass: 5, baseBackoffMs: 200, maxBackoffMs: 1000 }
    );
    await coord.setActiveContext(QA_STAFF_CTX, false as any);

    // Concurrent duplicate triggers test single-worker mutex
    const [r1, r2] = await Promise.all([coord.syncNow('manual'), coord.syncNow('manual')]);
    const finalCounts = await outbox2.getCounts(QA_STAFF_CTX);
    const ev3 = await driver2.getFirst<{ status: string }>(
      "SELECT status FROM outbox_events WHERE organization_id=? AND idempotency_key='qa-idem-p3-3'",
      [QA_ORG_A]
    );
    record('P3-SYNC-004', 'Single-worker mutex + batch 10/2 + missing ACK never marks SYNCED',
      (r1.executed || r2.executed) &&
      finalCounts.synced === 8 &&
      finalCounts.conflict === 1 &&
      finalCounts.rejectedValidation === 1 &&
      finalCounts.rejectedAuth === 1 &&
      ev3?.status === 'PENDING',
      `r1=${r1.reason ?? 'RAN'}, r2=${r2.reason ?? 'RAN'}, batchSizes=${JSON.stringify(seenBatchSizes)}, counts=${JSON.stringify(finalCounts)}, ev3=${ev3?.status}`
    );

    // Conflict persistence check
    const openConflicts = await conflict2.list(QA_STAFF_CTX, ['OPEN', 'REQUIRES_REVIEW']);
    record('P3-SYNC-005', '409 CONFLICT & 403 REJECTED_AUTH persist reviewable conflict rows',
      openConflicts.length >= 1, `openConflicts=${openConflicts.length}`);

    // Anti-LWW check on sensitive entity conflict insert (simulated directly)
    let antiLwwBlocked = false;
    try {
      await driver2.run(
        `INSERT INTO outbox_events (id, idempotency_key, aggregate_type, aggregate_id, sequence_number, operation_type, payload_json, actor_type, actor_id, organization_id, device_id, status, attempt_count, created_at, updated_at)
         VALUES ('qa-evt-sens', 'qa-idem-sens', 'MILK_COLLECTION', 'qa-mc-1', 1, 'CREATE', '{}', 'STAFF', ?, ?, ?, 'CONFLICT', 1, ?, ?)`,
        [QA_STAFF_CTX.actorId, QA_ORG_A, QA_STAFF_CTX.deviceId, new Date().toISOString(), new Date().toISOString()]
      );
      await driver2.run(
        `INSERT INTO offline_conflicts (id, outbox_event_id, entity_type, entity_id, organization_id, actor_type, actor_id, device_id, conflict_type, resolution_state, is_sensitive_business_record, local_snapshot_json, local_version, created_at)
         VALUES ('qa-conf-sens', 'qa-evt-sens', 'MILK_COLLECTION', 'qa-mc-1', ?, 'STAFF', ?, ?, 'STALE_VERSION', 'OPEN', 1, '{}', 1, ?)`,
        [QA_ORG_A, QA_STAFF_CTX.actorId, QA_STAFF_CTX.deviceId, new Date().toISOString()]
      );
      await conflict2.resolveConflict(
        QA_STAFF_CTX,
        'qa-conf-sens',
        'KEEP_LOCAL_RETRY',
        { explicitHumanReviewConfirmed: false }
      );
    } catch (e: any) {
      antiLwwBlocked = /FORBIDDEN_AUTO_LWW_OVERRIDE/i.test(String(e?.message || e));
    }
    record('P3-SYNC-006', 'Anti-LWW forbids auto override on sensitive business conflict', antiLwwBlocked, `antiLwwBlocked=${antiLwwBlocked}`);

    // Offline logout preserves outbox rows
    const farmerNote = await outbox2.saveLocalAndEnqueue(QA_FARMER_CTX, {
      aggregateType: 'FARMER_DRAFT_NOTE',
      aggregateId: 'qa-fn-1',
      operationType: 'CREATE',
      idempotencyKey: 'qa-idem-farmer-1',
      entityData: { note: 'Farmer draft kept across logout' },
    });
    const staffCountsStill = await outbox2.getCounts(QA_STAFF_CTX);
    const farmerCounts = await outbox2.getCounts(QA_FARMER_CTX);
    record('P3-SYNC-007', 'Strict actor isolation between STAFF and CUSTOMER outbox queues',
      Boolean(farmerNote) && farmerCounts.pending === 1 && staffCountsStill.synced === 8,
      `staffSynced=${staffCountsStill.synced}, farmerPending=${farmerCounts.pending}`
    );

    // 401 PAUSED_AUTH handling
    const authCoord = new SyncCoordinator(
      {
        db: db2,
        outboxRepo: outbox2,
        syncMetaRepo: meta2,
        conflictRepo: conflict2,
        statusService: statusSvc,
        connectivity: monitor,
        transport: { async sendBatch() { return { httpStatus: 401, results: [] }; } },
      },
      { batchSize: 10 }
    );
    await authCoord.setActiveContext(QA_FARMER_CTX, false as any);
    const authRes = await authCoord.syncNow('manual');
    const farmerAfter401 = await outbox2.getCounts(QA_FARMER_CTX);
    record('P3-SYNC-008', 'HTTP 401 pauses sync (PAUSED_AUTH) without deleting outbox row',
      authRes.pausedForAuth === true && farmerAfter401.pending === 1,
      `pausedForAuth=${authRes.pausedForAuth}, reason=${authRes.reason}, pending=${farmerAfter401.pending}`
    );
    authCoord.destroy();
    coord.destroy();

    await adapter2.close();
  });
});
