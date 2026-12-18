import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, withTestClock } from './test-harness.mjs';

const TEST_MORNING_CLOCK = '2026-12-18T08:30:00+05:30';
const TEST_MIDDAY_CLOSED_CLOCK = '2026-12-18T14:24:00+05:30';

const { OfflineSessionAuthorizationService } = await import(
  '../dist/infrastructure/security/OfflineSessionAuthorizationService.js'
);

async function seedRateChart(tenant, milkCategory, fat, snf, ratePerUnit) {
  const chartId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active, created_at)
     VALUES ($1, $2, $3, $4, $5, 'GRID', TRUE, NOW());`,
    [chartId, tenant.orgId, tenant.centerAId, `${milkCategory} Standard Chart`, milkCategory]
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

async function seedKioskSession(tenant, { businessDate, shift, status = 'OPEN', centerId = tenant.centerAId }) {
  const sessionId = crypto.randomUUID();
  const sessionCode = `SES-${businessDate}-${shift}-${Math.floor(1000 + Math.random() * 8999)}`;
  await tenant.tenantDb.query(
    `INSERT INTO kiosk_shift_sessions (
       id, session_code, organization_id, center_id, business_date, shift, status,
       opened_at, closed_at, opening_operator_id, device_identifier, device_name
     ) VALUES ($1, $2, $3, $4, $5::date, $6, $7, NOW(), $8, $9, 'KIOSK-TEST-01', 'Counter Kiosk 1');`,
    [
      sessionId,
      sessionCode,
      tenant.orgId,
      centerId,
      businessDate,
      shift,
      status,
      status === 'CLOSED' ? new Date(TEST_MORNING_CLOCK).toISOString() : null,
      tenant.operatorId,
    ]
  );
  return { sessionId, sessionCode };
}

describe('Offline Sync, Provisional Lifecycle, RFID Dairy Debit, Ledger Separation & Participation (on pg-mem)', () => {
  let tenant;
  let farmerA;
  let farmerB;
  let farmerC;
  let pendingFarmer;
  let rejectedFarmer;
  let cowChart;
  let bufChart;
  let authService;
  const businessDate = '2026-12-18';
  let openMorningSession;
  let closedEveningSession;
  let closedEveningLease;

  before(async () => withTestClock(TEST_MORNING_CLOCK, async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyName: 'Sahyadri Cooperative Union',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    authService = new OfflineSessionAuthorizationService();

    farmerA = await seedApprovedFarmer(tenant, { fullName: 'Anil Farmer', farmerCode: 'F-1001', milkCategory: 'COW' });
    farmerB = await seedApprovedFarmer(tenant, { fullName: 'Bhavna Producer', farmerCode: 'F-1002', milkCategory: 'BUFFALO' });
    farmerC = await seedApprovedFarmer(tenant, { fullName: 'Chetan NonDeliver', farmerCode: 'F-1003', milkCategory: 'COW' });

    // Seed pending & deleted farmers (must NOT inflate approved customer baseline)
    pendingFarmer = await seedApprovedFarmer(tenant, {
      fullName: 'Pending Provisional',
      farmerCode: 'P-9001',
      registrationStatus: 'PENDING_APPROVAL',
      status: 'DRAFT',
    });
    rejectedFarmer = await seedApprovedFarmer(tenant, {
      fullName: 'Soft Deleted Farmer',
      farmerCode: 'D-9002',
      isDeleted: true,
    });

    cowChart = await seedRateChart(tenant, 'COW', 4.0, 8.5, 45.0);
    bufChart = await seedRateChart(tenant, 'BUFFALO', 7.0, 9.0, 65.0);

    openMorningSession = await seedKioskSession(tenant, {
      businessDate,
      shift: 'MORNING',
      status: 'OPEN',
    });

    closedEveningSession = await seedKioskSession(tenant, {
      businessDate,
      shift: 'EVENING',
      status: 'CLOSED',
    });

    closedEveningLease = authService.generateAuthorization({
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      sessionId: closedEveningSession.sessionId,
      sessionCode: closedEveningSession.sessionCode,
      businessDate,
      shift: 'EVENING',
      deviceIdentifier: 'KIOSK-TEST-01',
      operatorId: tenant.operatorId,
    }).token;
  }));

  it('11.1 & 11.2: Bulk sync rejects missing lease on closed session as MANUAL_REVIEW, blocks batch token substitution, enforces idempotency, and returns RETRYABLE for PENDING_APPROVAL', async () => withTestClock(TEST_MORNING_CLOCK, async () => {
    const missingLeaseUuid = crypto.randomUUID();
    const validClosedUuid = crypto.randomUUID();
    const validIdemp = `sync-valid-${Date.now()}`;
    const pendingIntakeUuid = crypto.randomUUID();

    const openLease = authService.generateAuthorization({
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      sessionId: openMorningSession.sessionId,
      sessionCode: openMorningSession.sessionCode,
      businessDate,
      shift: 'MORNING',
      deviceIdentifier: 'KIOSK-TEST-01',
      operatorId: tenant.operatorId,
    }).token;

    // Mixed batch:
    // Item 1: closed session WITHOUT per-item lease -> MANUAL_REVIEW (must NOT inherit Item 2 or open token)
    // Item 2: closed session WITH original per-item lease -> SYNCED
    // Item 3: pending approval customer -> RETRYABLE (CUSTOMER_PENDING_APPROVAL), NEVER permanently dropped
    const res1 = await api
      .post('/api/v1/sync/bulk')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        batchId: `batch-${Date.now()}`,
        schemaVersion: 1,
        deviceId: 'KIOSK-TEST-01',
        offlineAuthorizationToken: openLease,
        transactions: [
          {
            clientIntakeUuid: missingLeaseUuid,
            idempotencyKey: `missing-lease-${Date.now()}`,
            customerId: farmerA.customerId,
            sessionId: closedEveningSession.sessionId,
            businessDate,
            milkCategory: 'COW',
            weightLiters: 10,
            fatPercentage: 4.0,
            snfPercentage: 8.5,
            ratePerLiter: 45,
            totalAmount: 450,
            rateChartVersionId: cowChart.versionId,
            deviceId: 'KIOSK-TEST-01',
          },
          {
            clientIntakeUuid: validClosedUuid,
            idempotencyKey: validIdemp,
            customerId: farmerA.customerId,
            sessionId: closedEveningSession.sessionId,
            businessDate,
            milkCategory: 'COW',
            weightLiters: 10,
            fatPercentage: 4.0,
            snfPercentage: 8.5,
            ratePerLiter: 45,
            totalAmount: 450,
            rateChartVersionId: cowChart.versionId,
            offlineAuthorizationToken: closedEveningLease,
            deviceId: 'KIOSK-TEST-01',
          },
          {
            clientIntakeUuid: pendingIntakeUuid,
            idempotencyKey: `pending-cust-${Date.now()}`,
            customerId: pendingFarmer.customerId,
            sessionId: openMorningSession.sessionId,
            businessDate,
            milkCategory: 'COW',
            weightLiters: 5,
            fatPercentage: 4.0,
            snfPercentage: 8.5,
            ratePerLiter: 45,
            totalAmount: 225,
            rateChartVersionId: cowChart.versionId,
            offlineAuthorizationToken: openLease,
            deviceId: 'KIOSK-TEST-01',
          },
        ],
      });

    assert.equal(res1.status, 200, JSON.stringify(res1.body));
    const rMissing = res1.body.results.find((r) => r.clientIntakeUuid === missingLeaseUuid);
    const rValid = res1.body.results.find((r) => r.clientIntakeUuid === validClosedUuid);
    const rPending = res1.body.results.find((r) => r.clientIntakeUuid === pendingIntakeUuid);

    assert.equal(rMissing.status, 'REJECTED');
    assert.equal(rMissing.errorCode, 'OFFLINE_AUTHORIZATION_MISSING');
    assert.equal(rValid.status, 'ACCEPTED');
    assert.equal(rPending.status, 'RETRYABLE');
    assert.equal(rPending.errorCode, 'CUSTOMER_PENDING_APPROVAL');

    // Approve pendingFarmer, then re-sync the queued item with original openLease -> must SYNC cleanly
    const appPending = await api
      .post(`/api/v1/customers/${pendingFarmer.customerId}/approve`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({});
    assert.equal(appPending.status, 200, JSON.stringify(appPending.body));

    const resAfterApprove = await api
      .post('/api/v1/sync/bulk')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        batchId: `batch-after-app-${Date.now()}`,
        schemaVersion: 1,
        deviceId: 'KIOSK-TEST-01',
        transactions: [
          {
            clientIntakeUuid: pendingIntakeUuid,
            idempotencyKey: `pending-cust-approved-${Date.now()}`,
            customerId: pendingFarmer.customerId,
            sessionId: openMorningSession.sessionId,
            businessDate,
            milkCategory: 'COW',
            weightLiters: 5,
            fatPercentage: 4.0,
            snfPercentage: 8.5,
            ratePerLiter: 45,
            totalAmount: 225,
            rateChartVersionId: cowChart.versionId,
            offlineAuthorizationToken: openLease,
            deviceId: 'KIOSK-TEST-01',
          },
        ],
      });
    assert.equal(resAfterApprove.status, 200);
    assert.equal(resAfterApprove.body.results[0].status, 'ACCEPTED');

    // Replay same valid item -> must report REPLAYED / isIdempotentReplay=true with ZERO double credit
    const replayRes = await api
      .post('/api/v1/sync/bulk')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        batchId: `batch-replay-${Date.now()}`,
        schemaVersion: 1,
        deviceId: 'KIOSK-TEST-01',
        transactions: [
          {
            clientIntakeUuid: validClosedUuid,
            idempotencyKey: validIdemp,
            customerId: farmerA.customerId,
            sessionId: closedEveningSession.sessionId,
            businessDate,
            milkCategory: 'COW',
            weightLiters: 10,
            fatPercentage: 4.0,
            snfPercentage: 8.5,
            ratePerLiter: 45,
            totalAmount: 450,
            rateChartVersionId: cowChart.versionId,
            offlineAuthorizationToken: closedEveningLease,
            deviceId: 'KIOSK-TEST-01',
          },
        ],
      });
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.body.results[0].isIdempotentReplay, true);

    const ledgerRes = await api
      .get(`/api/v1/ledger/accounts/${farmerA.customerId}`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(ledgerRes.status, 200);
    assert.equal(ledgerRes.body.data.currentBalance, 450);
  }));

  it('11.4: Provisional reconciliation preserves PENDING_APPROVAL, handles 409 conflicts, replays idempotently, and honors admin reject vs approve', async () => {
    const provUuid = crypto.randomUUID();
    const provMobile = '+919500112233';
    const embedding = Array.from({ length: 128 }, (_, i) => Number((Math.sin(i + 1) * 0.25).toFixed(6)));
    const recKey = `rec-${Date.now()}`;

    const recRes = await api
      .post('/api/v1/customers/reconcile-provisional')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        provisionalClientUuid: provUuid,
        idempotencyKey: recKey,
        centerId: tenant.centerAId,
        fullName: 'Offline Newly Enrolled Farmer',
        mobileNumber: provMobile,
        village: 'Kheda Village',
        permittedCategories: ['COW'],
        faceEmbedding: embedding,
        faceQualityScore: 86,
        faceConsentAccepted: true,
        faceConsentCapturedAt: new Date().toISOString(),
        faceModelVersion: 'sface_int8_2021dec',
        bankAccountHolderName: 'Offline Farmer Bank',
        bankName: 'State Bank',
        bankIfscCode: 'SBIN0001234',
        bankAccountNumber: '123456789012',
        bankConsentAccepted: true,
        deviceId: 'KIOSK-TEST-01',
      });

    assert.equal(recRes.status, 201, JSON.stringify(recRes.body));
    assert.equal(recRes.body.data.reconciliationStatus, 'CREATED_NEW');
    assert.equal(recRes.body.data.approvalStatus, 'PENDING_APPROVAL');
    assert.equal(recRes.body.data.customer?.registrationStatus, 'PENDING_APPROVAL');
    const createdCustomerId = recRes.body.data.resolvedCustomerId;
    assert.ok(createdCustomerId);

    // Replay same idempotencyKey -> 200 idempotentReplay without duplicate
    const recReplay = await api
      .post('/api/v1/customers/reconcile-provisional')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        provisionalClientUuid: provUuid,
        idempotencyKey: recKey,
        centerId: tenant.centerAId,
        fullName: 'Offline Newly Enrolled Farmer',
        mobileNumber: provMobile,
        permittedCategories: ['COW'],
        faceConsentAccepted: true,
        bankConsentAccepted: false,
      });
    assert.equal(recReplay.status, 200);
    assert.equal(recReplay.body.data.idempotentReplay, true);
    assert.equal(recReplay.body.data.resolvedCustomerId, createdCustomerId);

    // Mobile conflict with different farmer name -> 409 CONFLICT_REVIEW_REQUIRED
    const conflictRes = await api
      .post('/api/v1/customers/reconcile-provisional')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        provisionalClientUuid: crypto.randomUUID(),
        idempotencyKey: `rec-conflict-${Date.now()}`,
        centerId: tenant.centerAId,
        fullName: 'Different Person Claiming Same Mobile',
        mobileNumber: provMobile,
        permittedCategories: ['COW'],
        faceConsentAccepted: true,
        bankConsentAccepted: false,
      });
    assert.equal(conflictRes.status, 409, JSON.stringify(conflictRes.body));
    assert.equal(conflictRes.body.data.reconciliationStatus, 'CONFLICT_REVIEW_REQUIRED');

    const conflictsList = await api
      .get('/api/v1/customers/reconciliations/conflicts')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(conflictsList.status, 200);
    assert.ok(conflictsList.body.data.length >= 1);

    const resolveRes = await api
      .post(`/api/v1/customers/reconciliations/${conflictsList.body.data[0].id}/resolve`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ resolvedCustomerId: createdCustomerId });
    assert.equal(resolveRes.status, 200);

    // Admin rejects the newly reconciled provisional farmer -> status must become REJECTED
    const rejRes = await api
      .post(`/api/v1/customers/${createdCustomerId}/reject`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ reason: 'Incomplete KYC verification photo during audit' });
    assert.equal(rejRes.status, 200, JSON.stringify(rejRes.body));
    assert.equal(rejRes.body.data.registrationStatus, 'REJECTED');
  });

  it('11.3 & 11.5: Dairy Milk Debit RFID enforces purpose/revocation/cap, blocks closed-shift sales with 409 SHIFT_CLOSED, and Customer Ledger separates categories', async () => withTestClock(TEST_MORNING_CLOCK, async () => {
    // 1. Issue active DAIRY_MILK_DEBIT card (cap 10 L/day) linked to farmerA & a second revoked card
    const cardRes = await api
      .post('/api/v1/rfid/dairy-debit')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        cardUid: 'AA:BB:CC:01',
        issuedLabel: 'Staff Milk Debit #1',
        holderName: farmerA.fullName,
        assignedCenterId: tenant.centerAId,
        linkedCustomerId: farmerA.customerId,
        maxDailyLiters: 10,
      });
    assert.equal(cardRes.status, 201, JSON.stringify(cardRes.body));

    const revokeTargetRes = await api
      .post('/api/v1/rfid/dairy-debit')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        cardUid: 'AA:BB:CC:02',
        issuedLabel: 'Revoked Card Test',
        assignedCenterId: tenant.centerAId,
        maxDailyLiters: 5,
      });
    assert.equal(revokeTargetRes.status, 201);
    const revRes = await api
      .post(`/api/v1/rfid/dairy-debit/${revokeTargetRes.body.data.id}/revoke`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ reason: 'Lost card test' });
    assert.equal(revRes.status, 200);

    // Configure Dairy Sales Rate for COW = Rs 50/L
    const rateRes = await api
      .post('/api/v1/sales/rates')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        centerId: tenant.centerAId,
        milkCategory: 'COW',
        ratePerLiter: 50,
        pricingMode: 'FLAT_PER_LITER',
      });
    assert.equal(rateRes.status, 201, JSON.stringify(rateRes.body));

    // Lookup validates DAIRY_MILK_DEBIT card
    const lookupOk = await api
      .get('/api/v1/rfid/lookup/AABBCC01')
      .set('Authorization', `Bearer ${tenant.operatorToken}`);
    assert.equal(lookupOk.status, 200, JSON.stringify(lookupOk.body));
    assert.equal(lookupOk.body.data.cardPurpose, 'DAIRY_MILK_DEBIT');

    // Attempt sale with revoked card -> blocked
    const revokedSale = await api
      .post('/api/v1/sales')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        idempotencyKey: `sale-rev-${Date.now()}`,
        centerId: tenant.centerAId,
        cardUid: 'AA:BB:CC:02',
        milkCategory: 'COW',
        quantityLiters: 2,
      });
    assert.ok(revokedSale.status >= 400, 'Revoked card must fail');

    // Attempt sale exceeding 10L daily limit -> blocked
    const overCapSale = await api
      .post('/api/v1/sales')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        idempotencyKey: `sale-cap-${Date.now()}`,
        centerId: tenant.centerAId,
        cardUid: 'AA:BB:CC:01',
        milkCategory: 'COW',
        quantityLiters: 12,
      });
    assert.ok(overCapSale.status >= 400, 'Over daily cap sale must fail');

    // Valid 4L sale @ Rs 50 = Rs 200 debit to linked customer farmerA
    const saleKey = `sale-ok-${Date.now()}`;
    const validSale = await api
      .post('/api/v1/sales')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        idempotencyKey: saleKey,
        centerId: tenant.centerAId,
        cardUid: 'AA:BB:CC:01',
        milkCategory: 'COW',
        quantityLiters: 4,
      });
    assert.equal(validSale.status, 201, JSON.stringify(validSale.body));
    assert.equal(Number(validSale.body.data.totalAmount), 200);

    // Explicit closed-shift verification (mid-day gap 14:24 IST): RFID sale must return 409 SHIFT_CLOSED
    const closedGapSale = await withTestClock(TEST_MIDDAY_CLOSED_CLOCK, () =>
      api
        .post('/api/v1/sales')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .send({
          idempotencyKey: `sale-closed-${Date.now()}`,
          centerId: tenant.centerAId,
          cardUid: 'AA:BB:CC:01',
          milkCategory: 'COW',
          quantityLiters: 1,
        })
    );
    assert.equal(closedGapSale.status, 409, JSON.stringify(closedGapSale.body));
    assert.equal(closedGapSale.body.error?.code, 'SHIFT_CLOSED');

    // Seed explicit Advance (500) + Payout (100) + Feed Credit Sale (300) for farmerA
    const prod = await api
      .post('/api/v1/feed/products')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        name: 'Mineral Block',
        code: 'MIN-01',
        baseUnit: 'PIECE',
        sellingPrice: 300,
        defaultPurchasePrice: 200,
        initialStock: 10,
        centerId: tenant.centerAId,
      });
    assert.equal(prod.status, 201);
    const feedCredit = await api
      .post('/api/v1/feed/sales')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        customerId: farmerA.customerId,
        productId: prod.body.data.id,
        quantity: 1,
        centerId: tenant.centerAId,
        paymentMode: 'LEDGER_DEBIT',
        idempotencyKey: `f-cred-${Date.now()}`,
      });
    assert.equal(feedCredit.status, 201);

    await tenant.tenantDb.query(
      `INSERT INTO ledger_transactions (
         id, organization_id, center_id, customer_id, transaction_type, direction,
         amount, balance_after, reference_entity, reference_id, description, idempotency_key, created_by, created_at
       ) VALUES
         ($1, $2, $3, $4, 'ADVANCE_DEBIT', 'DEBIT', 500, 0, 'CUSTOMER_ADVANCE', $5, 'Cash advance', $6, $10, NOW()),
         ($7, $2, $3, $4, 'PAYMENT_PAYOUT_DEBIT', 'DEBIT', 100, 0, 'CUSTOMER_PAYMENT', $8, 'Bank payout', $9, $10, NOW());`,
      [
        crypto.randomUUID(),
        tenant.orgId,
        tenant.centerAId,
        farmerA.customerId,
        crypto.randomUUID(),
        `adv-${Date.now()}`,
        crypto.randomUUID(),
        crypto.randomUUID(),
        `pay-${Date.now()}`,
        tenant.adminId,
      ]
    );

    // Customer app /ledger/summary MUST cleanly separate each category
    const summaryRes = await api
      .get('/api/v1/ledger/summary')
      .set('Authorization', `Bearer ${farmerA.customerToken}`);
    assert.equal(summaryRes.status, 200, JSON.stringify(summaryRes.body));
    const s = summaryRes.body.data;
    assert.equal(s.totalMilkEarnings, 450);
    assert.equal(s.totalFeedDebits, 300, 'Feed debits must NOT include advances/payouts/dairy-milk-debits');
    assert.equal(s.totalDairyMilkDebits, 200);
    assert.equal(s.totalAdvances, 500);
    assert.equal(s.totalPayouts, 100);
  }));

  it('11.6 & 11.7: Participation computes distinct customers/masked mobiles, and /dairy-admin/metrics matches /dashboard/metrics with filters', async () => withTestClock(TEST_MORNING_CLOCK, async () => {
    // Seed 1 additional morning intake for farmerA (second delivery today) + 1 evening intake for farmerB
    await api
      .post('/api/v1/sync/bulk')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        batchId: `batch-part-${Date.now()}`,
        schemaVersion: 1,
        deviceId: 'KIOSK-TEST-01',
        transactions: [
          {
            clientIntakeUuid: crypto.randomUUID(),
            idempotencyKey: `part-a2-${Date.now()}`,
            customerId: farmerA.customerId,
            sessionId: openMorningSession.sessionId,
            businessDate,
            milkCategory: 'COW',
            weightLiters: 5,
            fatPercentage: 4.0,
            snfPercentage: 8.5,
            ratePerLiter: 45,
            totalAmount: 225,
            rateChartVersionId: cowChart.versionId,
            deviceId: 'KIOSK-TEST-01',
          },
          {
            clientIntakeUuid: crypto.randomUUID(),
            idempotencyKey: `part-b1-${Date.now()}`,
            customerId: farmerB.customerId,
            sessionId: closedEveningSession.sessionId,
            businessDate,
            milkCategory: 'BUFFALO',
            weightLiters: 8,
            fatPercentage: 7.0,
            snfPercentage: 9.0,
            ratePerLiter: 65,
            totalAmount: 520,
            rateChartVersionId: bufChart.versionId,
            offlineAuthorizationToken: closedEveningLease,
            deviceId: 'KIOSK-TEST-01',
          },
        ],
      });

    const partRes = await api
      .get(`/api/v1/collections/participation?businessDate=${businessDate}&includeCustomers=true`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(partRes.status, 200, JSON.stringify(partRes.body));
    const p = partRes.body.data;
    // Now 4 approved farmers (farmerA, farmerB, farmerC, + newly approved pendingFarmer); deletedFarmer excluded
    assert.equal(p.totalApprovedCustomers, 4);
    assert.equal(p.deliveredCount, 3, 'Distinct farmers delivered = 3 (farmerA + farmerB + pendingFarmer)');
    assert.equal(p.notDeliveredCount, 1);
    assert.equal(p.collectionCount, 4);
    assert.equal(p.cowDeliveringCustomers, 2);
    assert.equal(p.buffaloDeliveringCustomers, 1);
    for (const row of p.customers) {
      assert.ok(row.maskedMobile.includes('*'), 'Phone must be masked');
    }

    // Unified /dairy-admin/metrics and /dashboard/metrics must match identically & apply category/shift filters
    const daRes = await api
      .get(`/api/v1/dairy-admin/metrics?fromDate=${businessDate}&toDate=${businessDate}&milkCategory=BUFFALO`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    const dbRes = await api
      .get(`/api/v1/dashboard/metrics?fromDate=${businessDate}&toDate=${businessDate}&milkCategory=BUFFALO`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);

    assert.equal(daRes.status, 200, JSON.stringify(daRes.body));
    assert.equal(dbRes.status, 200, JSON.stringify(dbRes.body));
    assert.equal(daRes.body.data.totalMilkLiters, 8);
    assert.equal(daRes.body.data.totalMilkLiters, dbRes.body.data.todayCollection.totalLiters);
    assert.equal(daRes.body.data.transactionCount, dbRes.body.data.todayCollection.transactionCount);
    assert.equal(daRes.body.data.deliveredCount, dbRes.body.data.customers.deliveredCount);
  }));
});
