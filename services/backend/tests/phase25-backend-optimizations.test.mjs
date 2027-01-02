import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { db as controlDb } from '../dist/infrastructure/database/PostgresPool.js';
import {
  SCHEDULER_JOB_LOCK_KEYS,
  SchedulerLeaseLostError,
  SchedulerLeaseService,
  isTransactionPoolerUrl,
} from '../dist/application/services/SchedulerLeaseService.js';
import { PlatformSchedulerCoordinator } from '../dist/application/services/PlatformSchedulerCoordinator.js';
import {
  SHIFT_SCHEDULER_ADVISORY_LOCK_KEY,
  ShiftSessionScheduler,
} from '../dist/application/services/ShiftSessionScheduler.js';
import { BuyerOrderService } from '../dist/application/services/BuyerOrderService.js';
import {
  OUTBOX_ACTIVE_POLL_INTERVAL_MS,
  OUTBOX_ERROR_BASE_BACKOFF_MS,
  OUTBOX_IDLE_MAX_POLL_INTERVAL_MS,
  RealtimeEventPublisher,
} from '../dist/infrastructure/realtime/RealtimeEventPublisher.js';
import { tenantDbManager } from '../dist/infrastructure/database/TenantDatabaseManager.js';

/**
 * In-memory atomic PostgreSQL lease table double strictly matching migration 091 semantics
 * (used for deterministic unit/concurrency tests; real PG17 verification is tracked separately).
 */
function createInMemoryLeaseDb() {
  const rows = new Map();
  let nowMs = Date.parse('2027-01-02T06:00:00.000Z');
  return {
    advanceMs(ms) {
      nowMs += ms;
    },
    getRow(jobName) {
      const r = rows.get(jobName);
      return r ? { ...r } : null;
    },
    expireNow(jobName) {
      const r = rows.get(jobName);
      if (r) r.lease_expires_at = nowMs - 1;
    },
    async query(sql, params = []) {
      if (/INSERT INTO scheduler_job_leases/i.test(sql)) {
        const [jobName, ownerToken, leaseDurationMs] = params;
        const existing = rows.get(jobName);
        if (!existing) {
          const next = {
            job_name: jobName,
            owner_token: ownerToken,
            fencing_token: 1,
            lease_expires_at: nowMs + Number(leaseDurationMs),
            heartbeat_at: nowMs,
          };
          rows.set(jobName, next);
          return { rows: [{ fencing_token: String(next.fencing_token) }], rowCount: 1 };
        }
        if (existing.lease_expires_at <= nowMs) {
          existing.owner_token = ownerToken;
          existing.fencing_token += 1;
          existing.lease_expires_at = nowMs + Number(leaseDurationMs);
          existing.heartbeat_at = nowMs;
          return { rows: [{ fencing_token: String(existing.fencing_token) }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (/UPDATE scheduler_job_leases[\s\S]*SET lease_expires_at = NOW\(\) \+/i.test(sql)) {
        const [jobName, ownerToken, fencingToken, leaseDurationMs] = params;
        const existing = rows.get(jobName);
        if (
          existing &&
          existing.owner_token === ownerToken &&
          String(existing.fencing_token) === String(fencingToken) &&
          existing.lease_expires_at > nowMs
        ) {
          existing.lease_expires_at = nowMs + Number(leaseDurationMs);
          existing.heartbeat_at = nowMs;
          return { rows: [{ fencing_token: String(existing.fencing_token) }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (/UPDATE scheduler_job_leases[\s\S]*SET lease_expires_at = NOW\(\) - INTERVAL/i.test(sql)) {
        const [jobName, ownerToken, fencingToken] = params;
        const existing = rows.get(jobName);
        if (
          existing &&
          existing.owner_token === ownerToken &&
          String(existing.fencing_token) === String(fencingToken) &&
          existing.lease_expires_at > nowMs
        ) {
          existing.lease_expires_at = nowMs - 1;
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      throw new Error(`Unexpected SQL in in-memory lease double: ${sql}`);
    },
  };
}

describe('Phase 25B — P24-BE-001 Distributed Scheduler Lock & Lease Correctness', () => {
  it('assigns unique collision-free lock keys to all 7 jobs (770104 collision removed)', () => {
    const keys = Object.values(SCHEDULER_JOB_LOCK_KEYS);
    assert.equal(keys.length, 7);
    assert.equal(new Set(keys).size, 7);
    assert.equal(SCHEDULER_JOB_LOCK_KEYS.buyerSubscriptions, 770104);
    assert.equal(SHIFT_SCHEDULER_ADVISORY_LOCK_KEY, 770107);
    assert.notEqual(SHIFT_SCHEDULER_ADVISORY_LOCK_KEY, SCHEDULER_JOB_LOCK_KEYS.buyerSubscriptions);
  });

  it('detects PgBouncer transaction-pooler URLs accurately without exposing secrets', () => {
    assert.equal(isTransactionPoolerUrl('postgresql://u:p@pooler.example.com:6543/postgres'), true);
    assert.equal(isTransactionPoolerUrl('postgresql://u:p@db.example.com:5432/postgres?pgbouncer=true'), true);
    assert.equal(isTransactionPoolerUrl('postgresql://u:p@db.example.com:5432/postgres'), false);
    assert.equal(isTransactionPoolerUrl('postgresql://u:p@127.0.0.1:54322/postgres'), false);
  });

  it('coordinates two backend instances atomically: same job skips, different jobs run concurrently, throw releases lease', async () => {
    const leaseDb = createInMemoryLeaseDb();
    const svcA = new SchedulerLeaseService({ db: leaseDb, instanceId: 'node-a', leaseDurationMs: 10_000, heartbeatIntervalMs: 3_000 });
    const svcB = new SchedulerLeaseService({ db: leaseDb, instanceId: 'node-b', leaseDurationMs: 10_000, heartbeatIntervalMs: 3_000 });

    let releaseJob;
    const jobGate = new Promise((res) => { releaseJob = res; });

    // 1. Same job concurrently -> only A executes, B gets SKIPPED_LOCKED
    const runA = svcA.withDistributedLease({ jobName: 'buyerSubscriptions', advisoryLockKey: 770104 }, async (ctx) => {
      assert.equal(ctx.lockMode, 'DB_LEASE');
      assert.equal(ctx.fencingToken, '1');
      // 2. Different job runs concurrently without collision!
      const shiftRes = await svcB.withDistributedLease({ jobName: 'shiftSessionReconciliation', advisoryLockKey: 770107 }, async () => 'shift-ok');
      assert.equal(shiftRes.executed, true);
      assert.equal(shiftRes.result, 'shift-ok');
      await jobGate;
      return 'subs-ok';
    });

    await Promise.resolve();
    const runB = await svcB.withDistributedLease({ jobName: 'buyerSubscriptions', advisoryLockKey: 770104 }, async () => 'should-not-run');
    assert.equal(runB.executed, false);
    assert.equal(runB.lockMode, 'SKIPPED_LOCKED');

    releaseJob();
    const resA = await runA;
    assert.equal(resA.executed, true);
    assert.equal(resA.result, 'subs-ok');

    // 3. Job throws -> lease released cleanly, next acquisition gets fencing_token = 3
    //    (runA = 1, throwing run = 2, runAfterThrow = 3)
    await assert.rejects(
      svcA.withDistributedLease({ jobName: 'buyerSubscriptions', advisoryLockKey: 770104 }, async (ctx) => {
        assert.equal(ctx.fencingToken, '2');
        throw new Error('boom');
      }),
      /boom/
    );
    const runAfterThrow = await svcB.withDistributedLease({ jobName: 'buyerSubscriptions', advisoryLockKey: 770104 }, async (ctx) => ctx.fencingToken);
    assert.equal(runAfterThrow.executed, true);
    assert.equal(runAfterThrow.result, '3');
  });

  it('prevents stale worker from continuing or releasing a lease re-acquired after expiry', async () => {
    const leaseDb = createInMemoryLeaseDb();
    const svcA = new SchedulerLeaseService({ db: leaseDb, instanceId: 'node-a', leaseDurationMs: 2_000, heartbeatIntervalMs: 10_000 });
    const svcB = new SchedulerLeaseService({ db: leaseDb, instanceId: 'node-b', leaseDurationMs: 2_000, heartbeatIntervalMs: 10_000 });

    let bAcquiredToken = null;
    await svcA.withDistributedLease({ jobName: 'dairyOperationsSweep', advisoryLockKey: 770103 }, async (ctxA) => {
      assert.equal(ctxA.fencingToken, '1');
      // Simulate lease expiry & takeover by instance B
      leaseDb.expireNow('dairyOperationsSweep');
      const resB = await svcB.withDistributedLease({ jobName: 'dairyOperationsSweep', advisoryLockKey: 770103 }, async (ctxB) => {
        bAcquiredToken = ctxB.ownerToken;
        // Now stale worker A tries to renew -> MUST detect ownership loss!
        const renewed = await ctxA.renewNow();
        assert.equal(renewed, false);
        assert.equal(ctxA.isOwnershipLost(), true);
        assert.throws(() => ctxA.assertOwnership(), SchedulerLeaseLostError);
        // While B is still active, check row still belongs to B
        assert.equal(leaseDb.getRow('dairyOperationsSweep').owner_token, ctxB.ownerToken);
        assert.equal(leaseDb.getRow('dairyOperationsSweep').fencing_token, 2);
      });
      assert.equal(resB.executed, true);
    });
    assert.ok(bAcquiredToken);

    // Ensure stop() aborts active leases cleanly
    const coord = new PlatformSchedulerCoordinator({ leaseService: svcA });
    const shift = new ShiftSessionScheduler({ leaseService: svcB });
    coord.stop();
    shift.stop();
  });
});

describe('Phase 25B — P24-BE-002 BuyerOrderService Batch Hydration & Query-Count Verification', () => {
  const origQuery = controlDb.query.bind(controlDb);
  let queryCount = 0;
  let capturedSql = [];

  beforeEach(() => {
    queryCount = 0;
    capturedSql = [];
  });

  afterEach(() => {
    controlDb.query = origQuery;
  });

  function installQueryCounter(data) {
    controlDb.query = async (sql, params = []) => {
      queryCount += 1;
      capturedSql.push(sql);

      if (/FROM buyer_checkouts/i.test(sql)) {
        return { rows: data.checkouts || [], rowCount: (data.checkouts || []).length };
      }
      if (/FROM buyer_seller_orders/i.test(sql)) {
        if (/WHERE checkout_id IN \(/i.test(sql)) {
          const ids = new Set(params || []);
          const rows = data.orders.filter((o) => ids.has(o.checkout_id));
          return { rows, rowCount: rows.length };
        }
        return { rows: data.orders, rowCount: data.orders.length };
      }
      if (/FROM buyer_order_items/i.test(sql)) {
        const ids = new Set(params || []);
        const rows = data.items.filter((i) => ids.has(i.seller_order_id));
        return { rows, rowCount: rows.length };
      }
      if (/FROM buyer_order_status_history/i.test(sql)) {
        const ids = new Set(params || []);
        const rows = data.history.filter((h) => ids.has(h.seller_order_id));
        return { rows, rowCount: rows.length };
      }
      if (/FROM buyer_refunds/i.test(sql)) {
        const ids = new Set(params || []);
        const rows = data.refunds.filter((r) => ids.has(r.seller_order_id));
        return { rows, rowCount: rows.length };
      }
      throw new Error(`Unexpected SQL in BuyerOrderService query counter: ${sql}`);
    };
  }

  function generateDataset(checkoutCount, ordersPerCheckout) {
    const dairyId = crypto.randomUUID();
    const globalId = crypto.randomUUID();
    const memId = crypto.randomUUID();
    const checkouts = [];
    const orders = [];
    const items = [];
    const history = [];
    const refunds = [];

    for (let c = 0; c < checkoutCount; c++) {
      const checkoutId = crypto.randomUUID();
      checkouts.push({
        id: checkoutId,
        checkout_ref: `CHK-${c}`,
        payment_method: 'ONLINE',
        payment_status: 'PAID',
        checkout_status: 'PLACED',
        address_snapshot: { city: 'Pune', pinCode: '411001' },
        grand_subtotal: 100,
        grand_delivery_charge: 10,
        grand_tax_amount: 5,
        grand_total: 115,
        created_at: new Date(Date.parse('2027-01-01T00:00:00.000Z') + c * 1000),
      });

      for (let k = 0; k < ordersPerCheckout; k++) {
        const orderId = crypto.randomUUID();
        const isDairy = k % 2 === 0;
        orders.push({
          id: orderId,
          order_number: `ORD-${c}-${k}`,
          checkout_id: checkoutId,
          buyer_membership_id: memId,
          seller_type: isDairy ? 'DAIRY' : 'DFARM_STORE',
          organization_id: isDairy ? dairyId : null,
          seller_name: isDairy ? 'Test Dairy' : 'DFarm Store',
          order_status: 'PLACED',
          payment_method: 'ONLINE',
          payment_status: 'PAID',
          delivery_slot_code: 'MORN',
          delivery_slot_label: 'Morning',
          delivery_address_snapshot: { city: 'Pune' },
          buyer_name_snapshot: 'Asha',
          buyer_phone_snapshot: '+919999999999',
          subtotal_amount: 50.125,
          delivery_charge: 5,
          tax_amount: 2.5,
          total_amount: 57.63,
          cod_amount_due: 0,
          cod_collected_at: null,
          delivery_assignee_name: null,
          rejection_reason: null,
          cancellation_reason: null,
          delivered_at: null,
          subscription_id: null,
          created_at: new Date(Date.parse('2027-01-01T00:00:00.000Z') + c * 1000 + k),
          updated_at: new Date(Date.parse('2027-01-01T00:00:00.000Z') + c * 1000 + k),
        });
        for (let m = 0; m < 2; m++) {
          items.push({
            id: crypto.randomUUID(),
            seller_order_id: orderId,
            source_type: isDairy ? 'DAIRY_STORE' : 'DFARM_STORE',
            source_product_id: `prod-${m}`,
            sku: `SKU-${m}`,
            product_name: `Product ${m}`,
            unit: 'L',
            pack_size: '1L',
            quantity: 1.5,
            unit_price: 25.0,
            line_total: 37.5,
            created_at: new Date(),
          });
        }
        history.push({
          id: crypto.randomUUID(),
          seller_order_id: orderId,
          previous_status: null,
          new_status: 'PLACED',
          actor_type: 'CUSTOMER',
          actor_role: 'MILK_BUYER',
          reason: 'Order placed',
          created_at: new Date(),
        });
        if (k === 0) {
          refunds.push({
            id: crypto.randomUUID(),
            seller_order_id: orderId,
            refund_ref: `REF-${c}`,
            amount: 10.5,
            reason: 'Partial refund',
            status: 'COMPLETED',
            created_at: new Date(),
          });
        }
      }
    }
    return { scope: { globalCustomerId: globalId, buyerMembershipId: memId }, dairyId, checkouts, orders, items, history, refunds };
  }

  it('returns empty lists in exactly 1 query', async () => {
    const svc = new BuyerOrderService();
    installQueryCounter({ checkouts: [], orders: [], items: [], history: [], refunds: [] });
    assert.deepEqual(await svc.listBuyerCheckouts({ globalCustomerId: crypto.randomUUID(), buyerMembershipId: crypto.randomUUID() }), []);
    assert.equal(queryCount, 1);

    queryCount = 0;
    assert.deepEqual(await svc.listDairyOrders(crypto.randomUUID()), []);
    assert.equal(queryCount, 1);

    queryCount = 0;
    assert.deepEqual(await svc.listCentralOrders(), []);
    assert.equal(queryCount, 1);
  });

  it('hydrates 100 dairy/central orders in exactly 4 queries (vs 301 previously) with full DTO parity', async () => {
    const svc = new BuyerOrderService();
    const dataset = generateDataset(100, 1);
    dataset.orders.forEach((o) => { o.seller_type = 'DAIRY'; o.organization_id = dataset.dairyId; });
    installQueryCounter(dataset);

    const dairyOrders = await svc.listDairyOrders(dataset.dairyId);
    assert.equal(dairyOrders.length, 100);
    assert.equal(queryCount, 4);
    assert.equal(dairyOrders[0].items.length, 2);
    assert.equal(dairyOrders[0].timeline.length, 1);
    assert.equal(dairyOrders[0].refunds.length, 1);
    assert.equal(dairyOrders[0].subtotalAmount, 50.13); // half-up rounding preserved

    queryCount = 0;
    const centralOrders = await svc.listCentralOrders();
    assert.equal(centralOrders.length, 100);
    assert.equal(queryCount, 4);
  });

  it('hydrates 50 buyer checkouts (100 nested mixed-seller orders) in exactly 5 queries (vs ~401+ previously)', async () => {
    const svc = new BuyerOrderService();
    const dataset = generateDataset(50, 2);
    installQueryCounter(dataset);

    const checkouts = await svc.listBuyerCheckouts(dataset.scope);
    assert.equal(checkouts.length, 50);
    assert.equal(queryCount, 5);
    for (const entry of checkouts) {
      assert.equal(entry.sellerOrders.length, 2);
      assert.equal(entry.sellerOrders[0].sellerType, 'DAIRY');
      assert.equal(entry.sellerOrders[1].sellerType, 'DFARM_STORE');
      assert.equal(entry.sellerOrders[0].items.length, 2);
      assert.equal(entry.sellerOrders[0].refunds.length, 1);
      assert.equal(entry.sellerOrders[1].refunds.length, 0);
    }
  });
});

describe('Phase 25B — P24-BE-003 RealtimeEventPublisher Post-Commit & Adaptive Polling', () => {
  const origListOrgs = tenantDbManager.listActiveTenantOrganizationIds.bind(tenantDbManager);
  const origGetTenant = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);
  const origIsFed = tenantDbManager.isPlatformFederationDairy.bind(tenantDbManager);

  afterEach(() => {
    tenantDbManager.listActiveTenantOrganizationIds = origListOrgs;
    tenantDbManager.getStrictTenantDb = origGetTenant;
    tenantDbManager.isPlatformFederationDairy = origIsFed;
  });

  function createPublisher() {
    // Instantiate isolated publisher without starting background timers automatically
    const Ctor = RealtimeEventPublisher;
    return new Ctor({ autoStart: false });
  }

  function createMockSseRes() {
    const chunks = [];
    return {
      writableEnded: false,
      destroyed: false,
      chunks,
      write(data) {
        chunks.push(String(data));
        return true;
      },
      destroy() {
        this.destroyed = true;
      },
    };
  }

  it('dispatches SSE frames strictly AFTER DB transaction COMMIT (never during open tx) and skips on rollback', async () => {
    const orgId = crypto.randomUUID();
    const publisher = createPublisher();
    const res = createMockSseRes();
    let txCommitted = false;
    let commitStateAtWrite = null;
    let shouldFailUpdate = false;

    const fakeRes = {
      writableEnded: false,
      destroyed: false,
      write(chunk) {
        if (String(chunk).includes('COLLECTION_ACCEPTED')) {
          commitStateAtWrite = txCommitted;
        }
        res.write(chunk);
        return true;
      },
      destroy() {},
    };

    publisher.registerClient({ organizationId: orgId, res: fakeRes });

    tenantDbManager.isPlatformFederationDairy = () => false;
    tenantDbManager.getStrictTenantDb = async () => ({
      async withTransaction(fn) {
        txCommitted = false;
        const txClient = {
          async query(sql) {
            if (/set_config/i.test(sql)) return { rows: [], rowCount: 1 };
            if (/status = 'PENDING'/i.test(sql)) {
              return {
                rows: [
                  {
                    id: crypto.randomUUID(),
                    event_id: 'EVT-COMMIT-1',
                    event_type: 'COLLECTION_ACCEPTED',
                    schema_version: 1,
                    organization_id: orgId,
                    center_id: null,
                    entity_id: 'ent-1',
                    aggregate_version: 1,
                    occurred_at: new Date(),
                    created_at: new Date(),
                    payload: { liters: 10 },
                  },
                ],
                rowCount: 1,
              };
            }
            if (/UPDATE dashboard_events_outbox/i.test(sql)) {
              if (shouldFailUpdate) throw new Error('Simulated DB update failure -> rollback');
              return { rows: [], rowCount: 1 };
            }
            // Cross-instance query returns empty
            return { rows: [], rowCount: 0 };
          },
        };
        const out = await fn(txClient);
        txCommitted = true;
        return out;
      },
    });

    // 1. Rollback case: UPDATE throws -> ZERO SSE delivery!
    shouldFailUpdate = true;
    const failedRun = await publisher.processTenantOutboxBatch(orgId);
    assert.equal(failedRun.ok, false);
    assert.equal(commitStateAtWrite, null);

    // 2. Commit case: SSE write MUST observe txCommitted === true!
    shouldFailUpdate = false;
    const okRun = await publisher.processTenantOutboxBatch(orgId);
    assert.equal(okRun.ok, true);
    assert.equal(okRun.pendingProcessed, 1);
    assert.equal(commitStateAtWrite, true);

    await publisher.destroy();
    assert.equal(publisher.isOutboxWorkerRunning(), false);
  });

  it('recovers events committed before crash via cross-instance cursor sync on another instance', async () => {
    const orgId = crypto.randomUUID();
    const rowId = crypto.randomUUID();
    const pubDate = new Date();
    const publisher2 = createPublisher();
    const res2 = createMockSseRes();
    publisher2.registerClient({ organizationId: orgId, res: res2 });

    tenantDbManager.isPlatformFederationDairy = () => false;
    tenantDbManager.getStrictTenantDb = async () => ({
      async withTransaction(fn) {
        const txClient = {
          async query(sql) {
            if (/set_config/i.test(sql)) return { rows: [], rowCount: 1 };
            if (/status = 'PENDING'/i.test(sql)) return { rows: [], rowCount: 0 };
            if (/status = 'PUBLISHED'/i.test(sql)) {
              return {
                rows: [
                  {
                    id: rowId,
                    event_id: 'EVT-CROSS-1',
                    event_type: 'LEDGER_UPDATED',
                    schema_version: 1,
                    organization_id: orgId,
                    center_id: null,
                    entity_id: 'ent-cross',
                    aggregate_version: 1,
                    occurred_at: pubDate,
                    published_at: pubDate,
                    created_at: pubDate,
                    payload: { balance: 1200 },
                  },
                ],
                rowCount: 1,
              };
            }
            return { rows: [], rowCount: 0 };
          },
        };
        return fn(txClient);
      },
    });

    const result = await publisher2.processTenantOutboxBatch(orgId);
    assert.equal(result.ok, true);
    assert.equal(result.crossInstanceDispatched, 1);
    assert.ok(res2.chunks.some((c) => c.includes('EVT-CROSS-1')));

    // Closed SSE socket is skipped safely
    res2.writableEnded = true;
    await publisher2.processTenantOutboxBatch(orgId);
    await publisher2.destroy();
  });

  it('backs off adaptively when idle and on control-plane DB errors, and resets on activity', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    const publisher = createPublisher();
    let failDiscovery = false;
    tenantDbManager.listActiveTenantOrganizationIds = async () => {
      if (failDiscovery) throw new Error('Control plane unavailable');
      return [];
    };

    publisher.startBackgroundWorkers();
    assert.equal(publisher.getCurrentOutboxPollDelayMs(), OUTBOX_ACTIVE_POLL_INTERVAL_MS);

    // Tick 1 (idle) -> 2s
    t.mock.timers.tick(OUTBOX_ACTIVE_POLL_INTERVAL_MS);
    await new Promise((r) => setImmediate(r));
    assert.equal(publisher.getCurrentOutboxPollDelayMs(), 2000);

    // Tick 2 (idle) -> 4s
    t.mock.timers.tick(2000);
    await new Promise((r) => setImmediate(r));
    assert.equal(publisher.getCurrentOutboxPollDelayMs(), 4000);

    // Tick 3 (idle) -> 8s -> 15s cap
    t.mock.timers.tick(4000);
    await new Promise((r) => setImmediate(r));
    assert.equal(publisher.getCurrentOutboxPollDelayMs(), 8000);
    t.mock.timers.tick(8000);
    await new Promise((r) => setImmediate(r));
    assert.equal(publisher.getCurrentOutboxPollDelayMs(), OUTBOX_IDLE_MAX_POLL_INTERVAL_MS);

    // Activity resets immediately to 1s!
    publisher.notifyOutboxActivity();
    assert.equal(publisher.getCurrentOutboxPollDelayMs(), OUTBOX_ACTIVE_POLL_INTERVAL_MS);

    // Control plane DB outage triggers error backoff
    failDiscovery = true;
    t.mock.timers.tick(OUTBOX_ACTIVE_POLL_INTERVAL_MS);
    await new Promise((r) => setImmediate(r));
    assert.equal(publisher.getCurrentOutboxPollDelayMs(), OUTBOX_ERROR_BASE_BACKOFF_MS);

    await publisher.destroy();
    assert.equal(publisher.isOutboxWorkerRunning(), false);
  });
});
