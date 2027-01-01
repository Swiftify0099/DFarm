import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer } from './test-harness.mjs';

const sharedTypes = await import('@dfarm/shared-types');
const { PostgresShiftSessionRepository } = await import(
  '../dist/infrastructure/repositories/PostgresShiftSessionRepository.js'
);
const { PostgresCustomerRepository } = await import(
  '../dist/infrastructure/repositories/PostgresCustomerRepository.js'
);
const { PostgresCollectionTransactionRepository } = await import(
  '../dist/infrastructure/repositories/PostgresCollectionTransactionRepository.js'
);
const { PostgresRateChartRepository } = await import(
  '../dist/infrastructure/repositories/PostgresRateChartRepository.js'
);
const { PostgresLedgerRepository } = await import(
  '../dist/infrastructure/repositories/PostgresLedgerRepository.js'
);
const { GetActiveShiftSessionUseCase } = await import(
  '../dist/application/use-cases/sessions/ShiftSessionUseCases.js'
);
const { ProcessMilkIntakeUseCase } = await import(
  '../dist/application/use-cases/collections/MilkIntakeUseCases.js'
);
const { BulkCollectionSyncUseCase } = await import(
  '../dist/application/use-cases/collections/BulkCollectionSyncUseCase.js'
);
const { OfflineSessionAuthorizationService } = await import(
  '../dist/infrastructure/security/OfflineSessionAuthorizationService.js'
);
const { ShiftSessionScheduler } = await import(
  '../dist/application/services/ShiftSessionScheduler.js'
);

async function seedPublishedCowRateChart(tenant, ratePerUnit = 50.0, fat = 4.0, snf = 8.5) {
  const chartId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active, created_at)
     VALUES ($1, $2, $3, 'Cow Automated Shift Chart', 'COW', 'GRID', TRUE, NOW());`,
    [chartId, tenant.orgId, tenant.centerAId]
  );
  await tenant.tenantDb.query(
    `INSERT INTO rate_chart_versions (
       id, rate_chart_id, version_number, effective_from, is_approved, status, approved_by, approved_at, created_at
     ) VALUES ($1, $2, 1, '2020-01-01T00:00:00Z', TRUE, 'PUBLISHED', $3, NOW(), NOW());`,
    [versionId, chartId, tenant.adminId]
  );
  await tenant.tenantDb.query(
    `INSERT INTO rate_chart_cells (id, rate_chart_version_id, fat_percentage, snf_percentage, rate_per_unit)
     VALUES ($1, $2, $3, $4, $5);`,
    [crypto.randomUUID(), versionId, fat, snf, ratePerUnit]
  );
  return { chartId, versionId };
}

describe('Phase 3 & 4 Integration: Automatic Shift Windows, Rollover, Ledger & Feed Accounting, Permissions', () => {
  let tenant;
  let otherTenant;
  let farmerA;
  let farmerCenterB;
  let sessionRepo;
  let getActiveUseCase;
  let intakeUseCase;
  let bulkSyncUseCase;
  let authService;
  let productId;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyName: 'Sahyadri Auto-Shift Dairy',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    otherTenant = await seedIsolatedDairyTenant({ dairyName: 'External Neighbor Dairy' });

    farmerA = await seedApprovedFarmer(tenant, {
      farmerCode: 'SH-101',
      fullName: 'Vikram Deshmukh',
      centerId: tenant.centerAId,
      milkCategory: 'COW',
    });
    farmerCenterB = await seedApprovedFarmer(tenant, {
      farmerCode: 'SH-201',
      fullName: 'Kiran Center B',
      centerId: tenant.centerBId,
      milkCategory: 'COW',
    });

    await seedPublishedCowRateChart(tenant, 50.0, 4.0, 8.5);

    sessionRepo = new PostgresShiftSessionRepository();
    const customerRepo = new PostgresCustomerRepository();
    const txnRepo = new PostgresCollectionTransactionRepository();
    const rateChartRepo = new PostgresRateChartRepository();
    const ledgerRepo = new PostgresLedgerRepository();

    getActiveUseCase = new GetActiveShiftSessionUseCase(sessionRepo);
    intakeUseCase = new ProcessMilkIntakeUseCase(customerRepo, sessionRepo, txnRepo, rateChartRepo, ledgerRepo);
    bulkSyncUseCase = new BulkCollectionSyncUseCase(customerRepo, sessionRepo, txnRepo);
    authService = new OfflineSessionAuthorizationService();
  });

  it('Shift Schedule Boundaries: verifies 04:59, 05:00, 11:59, 12:00, 15:59, 16:00, 22:59, 23:00, next-day 05:00 & custom TZ', () => {
    const cases = [
      { utc: '2026-12-13T23:29:00.000Z', expectedShift: null, open: false, date: '2026-12-14', next: 'MORNING' }, // 04:59 IST
      { utc: '2026-12-13T23:30:00.000Z', expectedShift: 'MORNING', open: true, date: '2026-12-14', next: 'EVENING' }, // 05:00 IST
      { utc: '2026-12-14T06:29:59.000Z', expectedShift: 'MORNING', open: true, date: '2026-12-14', next: 'EVENING' }, // 11:59:59 IST
      { utc: '2026-12-14T06:30:00.000Z', expectedShift: null, open: false, date: '2026-12-14', next: 'EVENING' }, // 12:00 IST
      { utc: '2026-12-14T10:29:59.000Z', expectedShift: null, open: false, date: '2026-12-14', next: 'EVENING' }, // 15:59:59 IST
      { utc: '2026-12-14T10:30:00.000Z', expectedShift: 'EVENING', open: true, date: '2026-12-14', next: 'MORNING' }, // 16:00 IST
      { utc: '2026-12-14T17:29:59.000Z', expectedShift: 'EVENING', open: true, date: '2026-12-14', next: 'MORNING' }, // 22:59:59 IST
      { utc: '2026-12-14T17:30:00.000Z', expectedShift: null, open: false, date: '2026-12-14', next: 'MORNING' }, // 23:00 IST
      { utc: '2026-12-14T23:30:00.000Z', expectedShift: 'MORNING', open: true, date: '2026-12-15', next: 'EVENING' }, // next day 05:00 IST
    ];

    for (const tc of cases) {
      const ctx = sharedTypes.getShiftScheduleContext(new Date(tc.utc), 'Asia/Kolkata');
      assert.equal(ctx.shift, tc.expectedShift, `Failed shift at ${tc.utc}`);
      assert.equal(ctx.isCollectionOpen, tc.open, `Failed isCollectionOpen at ${tc.utc}`);
      assert.equal(ctx.businessDate, tc.date, `Failed date at ${tc.utc}`);
      assert.equal(ctx.nextShift, tc.next, `Failed nextShift at ${tc.utc}`);
      assert.equal(sharedTypes.resolveShiftInTimeZone(new Date(tc.utc), 'Asia/Kolkata'), tc.expectedShift);
    }

    // Timezone correctness (Asia/Dubai = UTC+04:00: 01:00 UTC is 05:00 GST -> MORNING)
    const dubai0500 = new Date('2026-12-14T01:00:00.000Z');
    assert.equal(sharedTypes.resolveShiftInTimeZone(dubai0500, 'Asia/Dubai'), 'MORNING');
    // At 01:00 UTC in Asia/Kolkata (06:30 IST) also MORNING; check 00:59 UTC = 04:59 Dubai (null) vs 06:29 IST (MORNING)
    const dubai0459 = new Date('2026-12-14T00:59:00.000Z');
    assert.equal(sharedTypes.resolveShiftInTimeZone(dubai0459, 'Asia/Dubai'), null);
    assert.equal(sharedTypes.resolveShiftInTimeZone(dubai0459, 'Asia/Kolkata'), 'MORNING');
  });

  it('Shift Lifecycle: auto-opens at 05:00, preserves totals on 12:00 auto-close, blocks 12:00-15:59, opens Evening at 16:00, handles concurrency & offline sync', async () => {
    const devA = 'KIOSK-AUTO-01';
    const devB = 'KIOSK-AUTO-02';

    const t0459 = new Date('2026-12-14T23:29:00.000Z'); // 04:59 IST on Dec 15 (closed)
    const closedPre = await getActiveUseCase.resolveState({
      centerId: tenant.centerAId,
      organizationId: tenant.orgId,
      operatorId: tenant.operatorId,
      operatorName: 'Counter Operator',
      deviceIdentifier: devA,
      now: t0459,
    });
    assert.equal(closedPre.session, null);
    assert.equal(closedPre.schedule.isCollectionOpen, false);

    // 05:00 IST -> Morning opens automatically; concurrent calls create ONLY ONE OPEN session
    const t0500 = new Date('2026-12-14T23:30:00.000Z'); // 05:00 IST on Dec 15
    const [m1, m2] = await Promise.all([
      getActiveUseCase.resolveState({
        centerId: tenant.centerAId,
        organizationId: tenant.orgId,
        operatorId: tenant.operatorId,
        operatorName: 'Counter Operator',
        deviceIdentifier: devA,
        now: t0500,
      }),
      getActiveUseCase.resolveState({
        centerId: tenant.centerAId,
        organizationId: tenant.orgId,
        operatorId: tenant.operatorId,
        operatorName: 'Counter Operator',
        deviceIdentifier: devA,
        now: t0500,
      }),
    ]);
    assert.ok(m1.session);
    assert.equal(m1.session.shift, 'MORNING');
    assert.equal(m1.session.businessDate, '2026-12-15');
    assert.equal(m1.session.status, 'OPEN');
    assert.equal(m1.session.id, m2.session?.id);

    // Separate device devB gets its own isolated session cleanly
    const otherDevMorning = await getActiveUseCase.resolveState({
      centerId: tenant.centerAId,
      organizationId: tenant.orgId,
      operatorId: tenant.operatorId,
      operatorName: 'Counter Operator',
      deviceIdentifier: devB,
      now: t0500,
    });
    assert.ok(otherDevMorning.session);
    assert.notEqual(otherDevMorning.session.id, m1.session.id);

    // Record milk intake at 08:00 IST on Dec 15 (10L @ 50/L = Rs 500)
    const t0800 = new Date('2026-12-15T02:30:00.000Z');
    const intakeMorning = await intakeUseCase.execute({
      organizationId: tenant.orgId,
      sessionId: m1.session.id,
      customerId: farmerA.customerId,
      milkCategory: 'COW',
      weightLiters: 10,
      fatPercentage: 4.0,
      snfPercentage: 8.5,
      identificationMethod: 'MANUAL_SEARCH',
      deviceId: devA,
      operatorId: tenant.operatorId,
      operatorName: 'Counter Operator',
      idempotencyKey: `auto-shift-intake-${Date.now()}`,
      now: t0800,
    });
    assert.equal(intakeMorning.transaction.totalAmount, 500);

    // Check DB totals updated on Morning session
    const morningBeforeClose = await sessionRepo.findById(m1.session.id, tenant.orgId);
    assert.equal(morningBeforeClose.totals.totalLiters, 10);
    assert.equal(morningBeforeClose.totals.totalAmount, 500);

    // Prepare offline lease BEFORE 12:00 closure to verify offline-to-online recovery preserves historical session sync
    const morningLease = authService.generateAuthorization({
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      sessionId: m1.session.id,
      sessionCode: m1.session.sessionCode,
      businessDate: '2026-12-15',
      shift: 'MORNING',
      deviceIdentifier: devA,
      operatorId: tenant.operatorId,
    }).token;

    // 12:00 IST on Dec 15 -> Morning auto-closes, returns null, does NOT return CLOSED Morning as active, does NOT create Evening!
    const t1200 = new Date('2026-12-15T06:30:00.000Z');
    const gap1200 = await getActiveUseCase.resolveState({
      centerId: tenant.centerAId,
      organizationId: tenant.orgId,
      operatorId: tenant.operatorId,
      operatorName: 'Counter Operator',
      deviceIdentifier: devA,
      now: t1200,
    });
    assert.equal(gap1200.session, null);
    assert.equal(gap1200.schedule.isCollectionOpen, false);
    assert.equal(gap1200.autoClosedSession?.id, m1.session.id);

    // Verify historical totals on closed morning session preserved & closed cleanly
    const morningAfterClose = await sessionRepo.findById(m1.session.id, tenant.orgId);
    assert.equal(morningAfterClose.status, 'CLOSED');
    assert.equal(morningAfterClose.totals.totalLiters, 10);
    assert.equal(morningAfterClose.totals.totalAmount, 500);

    // Repeated check at 15:59 IST -> still closed, NO Evening session created
    const t1559 = new Date('2026-12-15T10:29:59.000Z');
    const gap1559 = await getActiveUseCase.resolveState({
      centerId: tenant.centerAId,
      organizationId: tenant.orgId,
      operatorId: tenant.operatorId,
      operatorName: 'Counter Operator',
      deviceIdentifier: devA,
      now: t1559,
    });
    assert.equal(gap1559.session, null);

    // Live milk intake outside scheduled shift (15:59 IST) MUST be rejected with SHIFT_CLOSED
    await assert.rejects(
      () =>
        intakeUseCase.execute({
          organizationId: tenant.orgId,
          customerId: farmerA.customerId,
          milkCategory: 'COW',
          weightLiters: 5,
          fatPercentage: 4.0,
          snfPercentage: 8.5,
          identificationMethod: 'MANUAL_SEARCH',
          deviceId: devA,
          operatorId: tenant.operatorId,
          operatorName: 'Counter Operator',
          idempotencyKey: `closed-hours-reject-${Date.now()}`,
          now: t1559,
        }),
      (err) => err?.code === 'SHIFT_CLOSED' && err?.statusCode === 409
    );

    // Offline-to-online sync of collection captured during morning still succeeds cleanly into closed historical morning session
    const offlineSyncRes = await bulkSyncUseCase.execute({
      organizationId: tenant.orgId,
      operatorId: tenant.operatorId,
      operatorName: 'Counter Operator',
      authenticatedDeviceId: devA,
      requestId: `req-auto-${Date.now()}`,
      batch: {
        batchId: `batch-auto-${Date.now()}`,
        schemaVersion: 1,
        deviceId: devA,
        transactions: [
          {
            clientIntakeUuid: crypto.randomUUID(),
            idempotencyKey: `offline-hist-${Date.now()}`,
            customerId: farmerA.customerId,
            sessionId: m1.session.id,
            businessDate: '2026-12-15',
            shift: 'MORNING',
            milkCategory: 'COW',
            weightLiters: 4,
            fatPercentage: 4.0,
            snfPercentage: 8.5,
            ratePerLiter: 50,
            totalAmount: 200,
            identificationMethod: 'MANUAL_SEARCH',
            deviceId: devA,
            offlineAuthorizationToken: morningLease,
          },
        ],
      },
    });
    assert.equal(offlineSyncRes.results[0].status, 'ACCEPTED', JSON.stringify(offlineSyncRes.results));

    // Verify Scheduler leaves no duplicate Evening sessions during 12:00..15:59 and opens Evening at 16:00
    const scheduler = new ShiftSessionScheduler();
    await scheduler.reconcileAllTenantsOnce(t1559);
    const closedCheck1559 = await sessionRepo.findActiveSession(tenant.centerAId, devA, tenant.orgId);
    assert.equal(closedCheck1559, null);

    // 16:00 IST -> Evening opens automatically!
    const t1600 = new Date('2026-12-15T10:30:00.000Z');
    const evening1600 = await getActiveUseCase.resolveState({
      centerId: tenant.centerAId,
      organizationId: tenant.orgId,
      operatorId: tenant.operatorId,
      operatorName: 'Counter Operator',
      deviceIdentifier: devA,
      now: t1600,
    });
    assert.ok(evening1600.session);
    assert.equal(evening1600.session.shift, 'EVENING');
    assert.equal(evening1600.session.status, 'OPEN');

    // Simulate stale rollover directly: Evening still OPEN at next morning 05:00 IST (Dec 16) -> next-day intake auto-closes Evening & opens Dec 16 Morning
    const tNextDay0500 = new Date('2026-12-15T23:30:00.000Z'); // Dec 16 05:00 IST
    const rolloverIntake = await intakeUseCase.execute({
      organizationId: tenant.orgId,
      sessionId: evening1600.session.id, // client still holds stale previous sessionId across rollover
      customerId: farmerA.customerId,
      milkCategory: 'COW',
      weightLiters: 2,
      fatPercentage: 4.0,
      snfPercentage: 8.5,
      identificationMethod: 'MANUAL_SEARCH',
      deviceId: devA,
      operatorId: tenant.operatorId,
      operatorName: 'Counter Operator',
      idempotencyKey: `rollover-intake-${Date.now()}`,
      now: tNextDay0500,
    });
    assert.equal(rolloverIntake.transaction.totalAmount, 100);
    assert.equal(rolloverIntake.transaction.date, '2026-12-16');
    assert.equal(rolloverIntake.transaction.shift, 'MORNING');
    assert.notEqual(rolloverIntake.transaction.toJSON().sessionId, evening1600.session.id);

    const closedEveningCheck = await sessionRepo.findById(evening1600.session.id, tenant.orgId);
    assert.equal(closedEveningCheck.status, 'CLOSED');

    // Clean up devA Dec 16 morning session before other subtests via scheduler at 23:00
    await scheduler.reconcileAllTenantsOnce(new Date('2026-12-16T17:30:00.000Z')); // 23:00 IST Dec 16
    const afterNightClose = await sessionRepo.findActiveSession(tenant.centerAId, devA, tenant.orgId);
    assert.equal(afterNightClose, null);
  });

  it('Collection Operator Ledger & Feed Sale flow: stock decrement, ledger debit, idempotency, Billing no double-deduction, and strict center/role isolation', async () => {
    // 1. Admin creates Feed product & adds Center A stock (10 bags @ Rs 850) and Center B stock (5 bags)
    const prodRes = await api
      .post('/api/v1/feed/products')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        name: 'Kamdhenu Pellets 50kg',
        code: 'KMD-50',
        baseUnit: 'BAG',
        sellingPrice: 850,
        minimumStockLevel: 2,
      });
    assert.equal(prodRes.status, 201, JSON.stringify(prodRes.body));
    productId = prodRes.body.data.id;

    const stockARes = await api
      .post('/api/v1/feed/stock')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        productId,
        centerId: tenant.centerAId,
        quantity: 10,
        unitCost: 700,
        movementType: 'PURCHASE_IN',
        notes: 'Opening Center A inventory',
      });
    assert.equal(stockARes.status, 200, JSON.stringify(stockARes.body));

    const stockBRes = await api
      .post('/api/v1/feed/stock')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        productId,
        centerId: tenant.centerBId,
        quantity: 5,
        unitCost: 700,
        movementType: 'PURCHASE_IN',
      });
    assert.equal(stockBRes.status, 200, JSON.stringify(stockBRes.body));

    // 2. Unauthorized privileges must remain blocked for COLLECTION_OPERATOR:
    const unauthCreateProd = await api
      .post('/api/v1/feed/products')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({ name: 'Rogue', code: 'RG-1', baseUnit: 'BAG', sellingPrice: 100 });
    assert.equal(unauthCreateProd.status, 403);

    const unauthAdj = await api
      .post('/api/v1/ledger/adjustment')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({ customerId: farmerA.customerId, amount: 9999, direction: 'CREDIT', reason: 'hack' });
    assert.equal(unauthAdj.status, 403);

    // Cross-center isolation for center-restricted COLLECTION_OPERATOR:
    const crossCenterLedger = await api
      .get(`/api/v1/ledger/accounts/${farmerCenterB.customerId}`)
      .set('Authorization', `Bearer ${tenant.operatorToken}`);
    assert.equal(crossCenterLedger.status, 403);

    const crossCenterFeedSale = await api
      .post('/api/v1/feed/sales')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        customerId: farmerCenterB.customerId,
        productId,
        quantity: 1,
        paymentMode: 'LEDGER_DEBIT',
        idempotencyKey: `cross-ctr-${Date.now()}`,
      });
    assert.equal(crossCenterFeedSale.status, 403);

    // Cross-dairy isolation:
    // Different dairy operator cannot query farmerA (returns 404 from tenant-isolated DB, and explicit cross-org header returns 403)
    const crossDairyLedger = await api
      .get(`/api/v1/ledger/accounts/${farmerA.customerId}`)
      .set('Authorization', `Bearer ${otherTenant.operatorToken}`);
    assert.ok([403, 404].includes(crossDairyLedger.status), `Expected 403 or 404, got ${crossDairyLedger.status}`);

    const crossDairyHeaderLedger = await api
      .get(`/api/v1/ledger/accounts/${farmerA.customerId}`)
      .set('Authorization', `Bearer ${otherTenant.operatorToken}`)
      .set('x-organization-id', tenant.orgId);
    assert.equal(crossDairyHeaderLedger.status, 403);

    // 3. Operator views Center A feed catalog & farmerA initial balance (800 from milk collections in test above: 500 + 200 + 100 = 800)
    const opProductsRes = await api
      .get(`/api/v1/feed/products?centerId=${tenant.centerAId}`)
      .set('Authorization', `Bearer ${tenant.operatorToken}`);
    assert.equal(opProductsRes.status, 200, JSON.stringify(opProductsRes.body));
    const catProd = opProductsRes.body.data.find((p) => p.id === productId);
    assert.equal(catProd.currentStock, 10);
    assert.equal(catProd.pricePerUnit, 850);

    const opLedgerBefore = await api
      .get(`/api/v1/ledger/accounts/${farmerA.customerId}`)
      .set('Authorization', `Bearer ${tenant.operatorToken}`);
    assert.equal(opLedgerBefore.status, 200, JSON.stringify(opLedgerBefore.body));
    const balanceBefore = Number(opLedgerBefore.body.data.currentBalance);
    assert.equal(balanceBefore, 800);

    // 4. Collection Operator issues 2 bags on LEDGER_DEBIT (2 * 850 = Rs 1700) with idempotency key
    const saleIdemp = `feed-op-sale-${Date.now()}`;
    const saleRes = await api
      .post('/api/v1/feed/sales')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        customerId: farmerA.customerId,
        productId,
        quantity: 2,
        centerId: tenant.centerAId,
        paymentMode: 'LEDGER_DEBIT',
        notes: 'Counter feed issue',
        idempotencyKey: saleIdemp,
      });
    assert.equal(saleRes.status, 201, JSON.stringify(saleRes.body));
    assert.equal(saleRes.body.data.totalAmount, 1700);
    assert.equal(saleRes.body.data.remainingStock, 13); // 8 left in Center A + 5 untouched in Center B
    assert.equal(saleRes.body.data.balanceAfter, -900); // 800 - 1700

    // Retry with identical idempotency key -> ZERO double debit and ZERO double stock reduction
    const replayRes = await api
      .post('/api/v1/feed/sales')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        customerId: farmerA.customerId,
        productId,
        quantity: 2,
        centerId: tenant.centerAId,
        paymentMode: 'LEDGER_DEBIT',
        notes: 'Counter feed issue',
        idempotencyKey: saleIdemp,
      });
    assert.equal(replayRes.status, 200, JSON.stringify(replayRes.body));

    // Verify stock stayed at 8 (Center A) & 5 (Center B untouched)
    const afterProdsRes = await api
      .get('/api/v1/feed/products')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    const afterProd = afterProdsRes.body.data.find((p) => p.id === productId);
    assert.equal(afterProd.currentStock, 13); // 8 in Center A + 5 in Center B

    const afterCenterAProds = await api
      .get(`/api/v1/feed/products?centerId=${tenant.centerAId}`)
      .set('Authorization', `Bearer ${tenant.operatorToken}`);
    assert.equal(afterCenterAProds.body.data.find((p) => p.id === productId).currentStock, 8);

    // 5. Same ledger transaction visible identically across Collection App, Dairy Admin & Customer App
    const [opEntries, adminEntries, custEntries, custAccount] = await Promise.all([
      api
        .get(`/api/v1/ledger/entries?customerId=${farmerA.customerId}`)
        .set('Authorization', `Bearer ${tenant.operatorToken}`),
      api
        .get(`/api/v1/ledger/entries?customerId=${farmerA.customerId}`)
        .set('Authorization', `Bearer ${tenant.adminToken}`),
      api
        .get(`/api/v1/ledger/entries?customerId=${farmerA.customerId}`)
        .set('Authorization', `Bearer ${farmerA.customerToken}`),
      api
        .get(`/api/v1/ledger/accounts/${farmerA.customerId}`)
        .set('Authorization', `Bearer ${farmerA.customerToken}`),
    ]);
    assert.equal(opEntries.status, 200);
    assert.equal(adminEntries.status, 200);
    assert.equal(custEntries.status, 200);
    assert.equal(custAccount.status, 200);
    assert.equal(custAccount.body.data.currentBalance, -900);
    assert.equal(custAccount.body.data.totalFeedDebits, 1700);

    const feedDebitOp = opEntries.body.data.filter((e) => e.transactionType === 'FEED_PURCHASE_DEBIT');
    const feedDebitAdmin = adminEntries.body.data.filter((e) => e.transactionType === 'FEED_PURCHASE_DEBIT');
    const feedDebitCust = custEntries.body.data.filter((e) => e.transactionType === 'FEED_PURCHASE_DEBIT');
    assert.equal(feedDebitOp.length, 1);
    assert.equal(feedDebitAdmin.length, 1);
    assert.equal(feedDebitCust.length, 1);
    assert.equal(feedDebitOp[0].id, feedDebitAdmin[0].id);
    assert.equal(feedDebitOp[0].id, feedDebitCust[0].id);
    assert.equal(feedDebitCust[0].amount, 1700);

    // 6. Billing & settlement check: single Rs 1700 deduction (no double deduction)
    // Include Dairy-timezone today because the live feed sale API timestamps entries with NOW()
    const todayIst = sharedTypes.formatDateInTimeZone(new Date(), 'Asia/Kolkata');
    const billPeriodEnd = todayIst > '2026-12-31' ? todayIst : '2026-12-31';
    const billRes = await api
      .post('/api/v1/bills/generate')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        customerId: farmerA.customerId,
        periodStart: '2026-12-01',
        periodEnd: billPeriodEnd,
        cycleName: 'Dec Feed Check Cycle',
      });
    assert.equal(billRes.status, 201, JSON.stringify(billRes.body));
    assert.equal(billRes.body.data.grossMilkAmount, 800);
    assert.equal(billRes.body.data.feedPurchasesDebit, 1700);
    assert.equal(billRes.body.data.totalDebits, 1700);
    assert.equal(billRes.body.data.netPayableAmount, 0);
    assert.equal(billRes.body.data.remainingPayable, 0);
  });
});
