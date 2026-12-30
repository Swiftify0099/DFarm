import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService, withTestClock } from './test-harness.mjs';

const TEST_MORNING_CLOCK = '2026-12-18T08:30:00+05:30';
const TEST_MIDDAY_CLOSED_CLOCK = '2026-12-18T14:24:00+05:30';

const sharedTypes = await import('@dfarm/shared-types');
const { dairyMeasurementConfigService } = await import(
  '../dist/application/services/DairyMeasurementConfigService.js'
);
const { createTelemetryRateLimiter } = await import('../dist/middleware/rate-limit.js');
const { OfflineSessionAuthorizationService } = await import(
  '../dist/infrastructure/security/OfflineSessionAuthorizationService.js'
);

async function createStaffUser(tenant, { role = 'DAIRY_ADMIN', fullName = 'Second Admin' } = {}) {
  const userId = crypto.randomUUID();
  const phone = `+9194${Math.floor(10000000 + Math.random() * 89999999)}`;
  const email = `${role.toLowerCase()}-${Date.now()}-${Math.floor(Math.random() * 999)}@test.local`;
  const username = `u-${userId.slice(0, 8)}`;

  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7, 'ACTIVE', NOW(), NOW());`,
    [userId, tenant.orgId, username, fullName, email, phone, role]
  );
  await tenant.controlDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW())
     ON CONFLICT (user_id, center_id) DO NOTHING;`,
    [crypto.randomUUID(), userId, tenant.centerAId]
  );
  await tenant.tenantDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE', NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [userId, tenant.orgId, username, fullName, email, phone, role]
  );
  await tenant.tenantDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW())
     ON CONFLICT (user_id, center_id) DO NOTHING;`,
    [crypto.randomUUID(), userId, tenant.centerAId]
  );

  const token = tokenService.signToken({
    userId,
    organizationId: tenant.orgId,
    centerId: tenant.centerAId,
    role,
    actorType: 'STAFF',
    fullName,
    phoneNumber: phone,
  });

  return { userId, phone, token, role };
}

async function seedKioskSession(tenant, { businessDate, shift, status = 'OPEN', centerId = tenant.centerAId }) {
  const sessionId = crypto.randomUUID();
  const sessionCode = `SH-${businessDate.replace(/-/g, '')}-${shift[0]}-${Math.floor(1000 + Math.random() * 8999)}`;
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

describe('Root-Cause Regression Suite: Problems 1-4 & Metrics HTTP 429', () => {
  let tenant;
  let checker;
  let accountant;
  let farmer;
  let today;
  let activeShift;
  let otherShift;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyName: 'Root Cause Verification Dairy',
      adminRole: 'DAIRY_ADMIN',
    });
    checker = await createStaffUser(tenant, { role: 'DAIRY_ADMIN', fullName: 'Checker Admin' });
    accountant = await createStaffUser(tenant, { role: 'ACCOUNTANT', fullName: 'Dairy Accountant' });
    farmer = await seedApprovedFarmer(tenant, {
      fullName: 'Vikram Pawar',
      farmerCode: 'VP-101',
      milkCategory: 'COW',
    });
    today = sharedTypes.formatDateInTimeZone(new Date(TEST_MORNING_CLOCK), 'Asia/Kolkata');
    activeShift = sharedTypes.resolveShiftInTimeZone(new Date(TEST_MORNING_CLOCK), 'Asia/Kolkata');
    otherShift = activeShift === 'MORNING' ? 'EVENING' : 'MORNING';
  });

  it('P1: rejects FAT_SNF_DEGREE formula drafts missing degreeFactor/baseDegree & supports future effective dates on activate', async () => {
    const badFormulaRes = await api
      .post('/api/v1/rate-charts/draft')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        title: 'Bad Degree Formula Draft',
        milkCategory: 'COW',
        pricingMode: 'FORMULA',
        axesMode: 'FAT_SNF_DEGREE',
        pricingType: 'TWO_AXIS_FORMULA',
        centerId: tenant.centerAId,
        baseRate: 35,
        baseFat: 3.5,
        baseSnf: 8.5,
        fatFactor: 4.5,
        snfFactor: 2.0,
        // Missing baseDegree and degreeFactor -> must fail 400
      });
    assert.equal(badFormulaRes.status, 400, JSON.stringify(badFormulaRes.body));

    // Create active today chart v1
    const v1Draft = await api
      .post('/api/v1/rate-charts/draft')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        title: 'Current Active Cow Chart',
        milkCategory: 'COW',
        pricingMode: 'MANUAL_MATRIX',
        axesMode: 'FAT_SNF',
        pricingType: 'GRID',
        centerId: tenant.centerAId,
        effectiveDate: '2026-01-01',
        cells: [{ fatPercentage: 4.0, snfPercentage: 8.5, ratePerUnit: 44.0 }],
      });
    assert.equal(v1Draft.status, 201);
    await api.post(`/api/v1/rate-charts/${v1Draft.body.data.versionId}/submit`).set('Authorization', `Bearer ${tenant.adminToken}`).send({});
    await api.post(`/api/v1/rate-charts/${v1Draft.body.data.versionId}/approve`).set('Authorization', `Bearer ${checker.token}`).send({});
    const act1 = await api.post(`/api/v1/rate-charts/${v1Draft.body.data.chartId}/activate`).set('Authorization', `Bearer ${checker.token}`).send({ versionId: v1Draft.body.data.versionId });
    assert.equal(act1.status, 200);

    // Create future-dated chart for 2030-01-01, edit draft, approve & activate without marking v1 SUPERSEDED today
    const futureDraft = await api
      .post('/api/v1/rate-charts/draft')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        title: 'Future Cow Chart',
        chartId: v1Draft.body.data.chartId,
        milkCategory: 'COW',
        pricingMode: 'MANUAL_MATRIX',
        axesMode: 'FAT_SNF',
        pricingType: 'GRID',
        centerId: tenant.centerAId,
        effectiveDate: '2030-01-01',
        cells: [{ fatPercentage: 4.0, snfPercentage: 8.5, ratePerUnit: 49.0 }],
      });
    assert.equal(futureDraft.status, 201);

    const editRes = await api
      .put(`/api/v1/rate-charts/${futureDraft.body.data.versionId}`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        effectiveDate: '2030-02-01',
        cells: [{ fatPercentage: 4.0, snfPercentage: 8.5, ratePerUnit: 50.0 }],
      });
    assert.equal(editRes.status, 200, JSON.stringify(editRes.body));

    await api.post(`/api/v1/rate-charts/${futureDraft.body.data.versionId}/submit`).set('Authorization', `Bearer ${tenant.adminToken}`).send({});
    await api.post(`/api/v1/rate-charts/${futureDraft.body.data.versionId}/approve`).set('Authorization', `Bearer ${checker.token}`).send({});
    const actFuture = await api
      .post(`/api/v1/rate-charts/${v1Draft.body.data.chartId}/activate`)
      .set('Authorization', `Bearer ${checker.token}`)
      .send({ versionId: futureDraft.body.data.versionId });
    assert.equal(actFuture.status, 200);

    const verRows = await tenant.tenantDb.query(
      `SELECT id, status, effective_to FROM rate_chart_versions WHERE id = $1 LIMIT 1;`,
      [v1Draft.body.data.versionId]
    );
    assert.equal(verRows.rows[0].status, 'PUBLISHED');
    assert.ok(verRows.rows[0].effective_to !== null, 'Prior published version should have effective_to capped before future chart');
  });

  it('P2: Atomic dairy creation with measurementConfig fails closed on invalid config and persists exact FAT_SNF_DEGREE config without silent fallback', async () => {
    const superAdminId = crypto.randomUUID();
    await tenant.controlDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, '00000000-0000-0000-0000-000000000001', $2, 'Platform Owner', $3, '+919999999999', 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE', NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [superAdminId, `sa-${Date.now()}`, `sa-${Date.now()}@test.local`]
    );
    const superAdminToken = tokenService.signToken({
      userId: superAdminId,
      organizationId: '00000000-0000-0000-0000-000000000001',
      role: 'SUPER_ADMIN',
      actorType: 'STAFF',
      fullName: 'Platform Owner',
      phoneNumber: '+919999999999',
    });

    const badName = `BadCfgDairy-${Date.now()}`;
    const badCreateRes = await api
      .post('/api/v1/dairies')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: badName,
        businessEmail: `badcfg-${Date.now()}@test.local`,
        primaryAdminName: 'Admin One',
        primaryAdminMobile: '9876500001',
        measurementConfig: {
          fatEnabled: false,
          fatRequired: true,
          fatUsedForRate: false,
          snfEnabled: false,
          degreeEnabled: false,
        },
      });
    assert.equal(badCreateRes.status, 400);
    const leakedOrg = await tenant.controlDb.query(
      `SELECT id FROM organizations WHERE name = $1;`,
      [badName]
    );
    assert.equal(leakedOrg.rows.length, 0, 'Invalid measurementConfig must not create partial dairy');

    const goodName = `DegreeDairy-${Date.now()}`;
    const okCreateRes = await api
      .post('/api/v1/dairies')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: goodName,
        businessEmail: `degcfg-${Date.now()}@test.local`,
        primaryAdminName: 'Admin Two',
        primaryAdminMobile: '9876500002',
        hasOwnShop: false,
        measurementConfig: {
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: true,
          snfRequired: true,
          snfUsedForRate: true,
          degreeEnabled: true,
          degreeRequired: true,
          degreeUsedForRate: true,
          degreeMin: 20,
          degreeMax: 35,
          morningShiftStartHour: 5,
          morningShiftEndHour: 13,
        },
      });
    assert.equal(okCreateRes.status, 201, JSON.stringify(okCreateRes.body));
    const newOrgId = okCreateRes.body.data.id;
    assert.equal(okCreateRes.body.data.measurementConfig.pricingAxesMode, 'FAT_SNF_DEGREE');
    assert.equal(okCreateRes.body.data.measurementConfig.degreeUsedForRate, true);

    const cfgRow = await dairyMeasurementConfigService.getActiveConfig(newOrgId);
    assert.equal(cfgRow.pricingAxesMode, 'FAT_SNF_DEGREE');
    assert.equal(cfgRow.degreeMin, 20);
    assert.equal(cfgRow.degreeMax, 35);
    assert.equal(cfgRow.versionNumber, 1);
  });

  it('P3: Degree formula rejects missing baseDegree/degreeFactor, and same-day shift mismatch blocks wrong shift intake & exposes close path', async () => withTestClock(TEST_MORNING_CLOCK, async () => {
    // 1. P3B Critical Degree Formula Validation
    const missingDegParamRes = sharedTypes.calculateAuthoritativeMilkPrice({
      chart: {
        chartId: 'c-deg',
        versionId: 'v-deg',
        versionNumber: 1,
        milkCategory: 'COW',
        pricingType: 'TWO_AXIS_FORMULA',
        axesMode: 'FAT_SNF_DEGREE',
        baseRate: 40,
        baseFat: 4.0,
        baseSnf: 8.5,
        fatFactor: 4.0,
        snfFactor: 2.0,
        cells: [],
      },
      milkCategory: 'COW',
      weightLiters: 10,
      fatPercentage: 4.2,
      snfPercentage: 8.5,
      degreeValue: 28,
    });
    assert.equal(missingDegParamRes.isValid, false);
    assert.equal(missingDegParamRes.errorCode, 'INVALID_FORMULA_DEFINITION');

    const totalSolidsMissingDeg = sharedTypes.calculateAuthoritativeMilkPrice({
      chart: {
        chartId: 'c-ts',
        versionId: 'v-ts',
        versionNumber: 1,
        milkCategory: 'COW',
        pricingType: 'TOTAL_SOLIDS_FORMULA',
        axesMode: 'FAT_SNF_DEGREE',
        baseRate: 40,
        baseFat: 4.0,
        baseSnf: 8.5,
        fatFactor: 4.0,
        snfFactor: 2.0,
        cells: [],
      },
      milkCategory: 'COW',
      weightLiters: 10,
      fatPercentage: 4.2,
      snfPercentage: 8.5,
      degreeValue: 28,
    });
    assert.equal(totalSolidsMissingDeg.isValid, false);
    assert.equal(totalSolidsMissingDeg.errorCode, 'INVALID_FORMULA_DEFINITION');

    // 2. P3D Same-day shift boundary test: stale open session in the OTHER shift on TODAY's businessDate
    const wrongShiftSession = await seedKioskSession(tenant, {
      businessDate: today,
      shift: otherShift,
      status: 'OPEN',
    });

    // Active session lookup automatically closes same-day stale opposite-shift session and rolls over cleanly
    const activeRes = await api
      .get(`/api/v1/collections/sessions/active?centerId=${tenant.centerAId}&shift=${activeShift}&businessDate=${today}`)
      .set('Authorization', `Bearer ${tenant.operatorToken}`);
    assert.equal(activeRes.status, 200, JSON.stringify(activeRes.body));
    assert.equal(activeRes.body.autoClosedSessionCode, wrongShiftSession.sessionCode);

    const closedCheck = await tenant.tenantDb.query(
      `SELECT status FROM kiosk_shift_sessions WHERE id = $1 LIMIT 1;`,
      [wrongShiftSession.sessionId]
    );
    assert.equal(closedCheck.rows[0].status, 'CLOSED');

    // Recording collection into an explicitly closed wrong-shift session works or resolves current shift:
    // Offline bulk sync rejects item/lease with wrong shift vs session
    const validSession = activeRes.body.data
      ? { sessionId: activeRes.body.data.id, sessionCode: activeRes.body.data.sessionCode }
      : await seedKioskSession(tenant, {
          businessDate: today,
          shift: activeShift,
          status: 'OPEN',
        });
    const authSvc = new OfflineSessionAuthorizationService();
    const mismatchedLease = authSvc.generateAuthorization({
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      sessionId: validSession.sessionId,
      sessionCode: validSession.sessionCode,
      businessDate: today,
      shift: otherShift,
      deviceIdentifier: 'KIOSK-TEST-01',
      operatorId: tenant.operatorId,
    }).token;

    const badSyncRes = await api
      .post('/api/v1/sync/bulk')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        batchId: `mismatch-sync-${Date.now()}`,
        schemaVersion: 1,
        deviceId: 'KIOSK-TEST-01',
        offlineAuthorizationToken: mismatchedLease,
        transactions: [
          {
            clientIntakeUuid: crypto.randomUUID(),
            idempotencyKey: `sync-shift-mismatch-${Date.now()}`,
            customerId: farmer.customerId,
            sessionId: validSession.sessionId,
            businessDate: today,
            shift: activeShift,
            milkCategory: 'COW',
            weightLiters: 5,
            fatPercentage: 4.0,
            snfPercentage: 8.5,
            ratePerLiter: 44.0,
            totalAmount: 220.0,
            deviceId: 'KIOSK-TEST-01',
          },
        ],
      });
    assert.equal(badSyncRes.status, 200);
    assert.equal(badSyncRes.body.results[0].status, 'REJECTED');
    assert.equal(badSyncRes.body.results[0].errorCode, 'OFFLINE_SESSION_MISMATCH');

    // Offline bulk sync also rejects item.shift mismatch against target session.shift
    const badItemShiftRes = await api
      .post('/api/v1/sync/bulk')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        batchId: `mismatch-item-shift-${Date.now()}`,
        schemaVersion: 1,
        deviceId: 'KIOSK-TEST-01',
        transactions: [
          {
            clientIntakeUuid: crypto.randomUUID(),
            idempotencyKey: `sync-item-shift-${Date.now()}`,
            customerId: farmer.customerId,
            sessionId: validSession.sessionId,
            businessDate: today,
            shift: otherShift,
            milkCategory: 'COW',
            weightLiters: 5,
            fatPercentage: 4.0,
            snfPercentage: 8.5,
            ratePerLiter: 44.0,
            totalAmount: 220.0,
            deviceId: 'KIOSK-TEST-01',
          },
        ],
      });
    assert.equal(badItemShiftRes.status, 200);
    assert.equal(badItemShiftRes.body.results[0].status, 'REJECTED');
    assert.equal(badItemShiftRes.body.results[0].errorCode, 'SESSION_SHIFT_MISMATCH');

    // Valid collection succeeds in the valid open session -> credits farmer ₹440 for P4 tests
    const okIntakeRes = await api
      .post('/api/v1/collections/intake')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        customerId: farmer.customerId,
        sessionId: validSession.sessionId,
        milkCategory: 'COW',
        weightLiters: 10,
        fatPercentage: 4.0,
        snfPercentage: 8.5,
        deviceId: 'KIOSK-TEST-01',
        idempotencyKey: `ok-intake-p4-${Date.now()}`,
      });
    assert.equal(okIntakeRes.status, 201, JSON.stringify(okIntakeRes.body));

    // Explicit closed-shift verification during IST mid-day gap (14:24 IST) -> 409 SHIFT_CLOSED
    const closedGapRes = await withTestClock(TEST_MIDDAY_CLOSED_CLOCK, () =>
      api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .send({
          customerId: farmer.customerId,
          sessionId: validSession.sessionId,
          milkCategory: 'COW',
          weightLiters: 5,
          fatPercentage: 4.0,
          snfPercentage: 8.5,
          deviceId: 'KIOSK-TEST-01',
          idempotencyKey: `closed-gap-p3-${Date.now()}`,
        })
    );
    assert.equal(closedGapRes.status, 409, JSON.stringify(closedGapRes.body));
    assert.equal(closedGapRes.body.error?.code, 'SHIFT_CLOSED');
  }));

  it('P4D/4E/4F: enforces single-payment idempotency & payload mismatch, multi-bill allocations, and multi-checker segregation', async () => {
    // Seed a second collection & generate TWO separate open bills (Bill A: 500, Bill B: 400 -> Total 900)
    await tenant.tenantDb.query(
      `UPDATE customer_ledger_accounts SET current_balance = 900.00 WHERE customer_id = $1 AND organization_id = $2;`,
      [farmer.customerId, tenant.orgId]
    );
    const bp1Id = crypto.randomUUID();
    const bp2Id = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO billing_periods (id, organization_id, center_id, period_name, start_date, end_date, cycle_type, status)
       VALUES ($1, $3, $4, 'Cycle A', '2026-11-01', '2026-11-15', 'FIFTEEN_DAY', 'FINALIZED'),
              ($2, $3, $4, 'Cycle B', '2026-11-16', '2026-11-30', 'FIFTEEN_DAY', 'FINALIZED');`,
      [bp1Id, bp2Id, tenant.orgId, tenant.centerAId]
    );
    const billAId = crypto.randomUUID();
    const billBId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO monthly_bills (
         id, billing_period_id, customer_id, center_id, organization_id, bill_number, bill_status,
         payment_status, amount_paid, remaining_payable, total_milk_weight, gross_milk_amount,
         total_credits, total_debits, closing_balance, net_payable_amount
       ) VALUES
         ($1, $3, $5, $6, $7, 'BILL-MB-A', 'FINALIZED', 'UNPAID', 0, 500, 10, 500, 500, 0, 500, 500),
         ($2, $4, $5, $6, $7, 'BILL-MB-B', 'FINALIZED', 'UNPAID', 0, 400, 10, 400, 400, 0, 400, 400);`,
      [billAId, billBId, bp1Id, bp2Id, farmer.customerId, tenant.centerAId, tenant.orgId]
    );

    // 1. P4F Maker-Checker: Accountant OR Dairy Admin in multi-checker dairy cannot confirmImmediate = true
    const blockedSelfSettle = await api
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        customerId: farmer.customerId,
        amount: 750,
        paymentMethod: 'BANK_TRANSFER',
        transactionReference: 'UTR-SELF-BLOCKED',
        confirmImmediate: true,
        billAllocations: [
          { billId: billAId, amount: 500 },
          { billId: billBId, amount: 250 },
        ],
        idempotencyKey: `pay-self-block-${Date.now()}`,
      });
    assert.equal(blockedSelfSettle.status, 403);
    assert.equal(blockedSelfSettle.body.code, 'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED');

    // Accountant submitting without confirmImmediate gets SUBMITTED (pending checker approval)
    const payKey = `pay-multi-${Date.now()}`;
    const createPendingRes = await api
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({
        customerId: farmer.customerId,
        amount: 750,
        paymentMethod: 'BANK_TRANSFER',
        transactionReference: 'UTR-MULTI-750',
        billAllocations: [
          { billId: billAId, amount: 500 },
          { billId: billBId, amount: 250 },
        ],
        idempotencyKey: payKey,
      });
    assert.equal(createPendingRes.status, 201, JSON.stringify(createPendingRes.body));
    assert.equal(createPendingRes.body.data.status, 'SUBMITTED');
    const payoutId = createPendingRes.body.data.id;

    // 2. P4D Idempotency Replay & Payload Mismatch
    const replayRes = await api
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({
        customerId: farmer.customerId,
        amount: 750,
        paymentMethod: 'BANK_TRANSFER',
        transactionReference: 'UTR-MULTI-750',
        billAllocations: [
          { billId: billAId, amount: 500 },
          { billId: billBId, amount: 250 },
        ],
        idempotencyKey: payKey,
      });
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.body.data.isIdempotentReplay, true);
    assert.equal(replayRes.body.data.id, payoutId);

    const mismatchRes = await api
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({
        customerId: farmer.customerId,
        amount: 600, // Different amount on same idempotencyKey!
        paymentMethod: 'BANK_TRANSFER',
        billAllocations: [{ billId: billAId, amount: 500 }],
        idempotencyKey: payKey,
      });
    assert.equal(mismatchRes.status, 409);
    assert.equal(mismatchRes.body.code, 'IDEMPOTENCY_PAYLOAD_MISMATCH');

    // Self-approval by creator blocked (403)
    const selfApproveRes = await api
      .post(`/api/v1/payments/payouts/${payoutId}/approve`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({});
    assert.equal(selfApproveRes.status, 403);

    // Independent checker approves & confirms settlement -> settles BOTH Bill A and Bill B atomically!
    const approveRes = await api
      .post(`/api/v1/payments/payouts/${payoutId}/approve`)
      .set('Authorization', `Bearer ${checker.token}`)
      .send({ comments: 'Verified multi-bill settlement' });
    assert.equal(approveRes.status, 200, JSON.stringify(approveRes.body));

    const confirmRes = await api
      .post(`/api/v1/payments/payouts/${payoutId}/confirm`)
      .set('Authorization', `Bearer ${checker.token}`)
      .send({ paymentReference: 'UTR-MULTI-750-CONFIRMED' });
    assert.equal(confirmRes.status, 200, JSON.stringify(confirmRes.body));

    const billsCheck = await tenant.tenantDb.query(
      `SELECT id, payment_status, amount_paid, remaining_payable FROM monthly_bills WHERE id IN ($1, $2);`,
      [billAId, billBId]
    );
    const mapBills = new Map(billsCheck.rows.map((r) => [r.id, r]));
    assert.equal(mapBills.get(billAId).payment_status, 'PAID');
    assert.equal(Number(mapBills.get(billAId).remaining_payable), 0);
    assert.equal(mapBills.get(billBId).payment_status, 'PARTIALLY_PAID');
    assert.equal(Number(mapBills.get(billBId).amount_paid), 250);
    assert.equal(Number(mapBills.get(billBId).remaining_payable), 150);

    const ledgerBal = await tenant.tenantDb.query(
      `SELECT current_balance FROM customer_ledger_accounts WHERE customer_id = $1;`,
      [farmer.customerId]
    );
    assert.equal(Number(ledgerBal.rows[0].current_balance), 150);
  });

  it('P4G: Union Bank bulk file export produces FILE_READY / FILE_EXPORTED (not SUBMITTED_TO_BANK) until explicit mark-submitted', async () => withTestClock(TEST_MORNING_CLOCK, async () => {
    const farmerBatch = await seedApprovedFarmer(tenant, {
      fullName: 'Ganesh Kulkarni',
      farmerCode: 'GK-202',
      milkCategory: 'COW',
    });
    await tenant.tenantDb.query(
      `UPDATE customers
       SET bank_name = 'Union Bank of India',
           bank_account_number = '998877665544',
           bank_ifsc_code = 'UBIN0530786',
           bank_account_holder_name = $1,
           bank_verification_status = 'VERIFIED'
       WHERE id = $2;`,
      [farmerBatch.fullName, farmerBatch.customerId]
    );
    const activeOpenRes = await api
      .get(`/api/v1/collections/sessions/active?centerId=${tenant.centerAId}&shift=${activeShift}&businessDate=${today}`)
      .set('Authorization', `Bearer ${tenant.operatorToken}`);
    const batchSessId = activeOpenRes.body?.data?.id;
    assert.ok(batchSessId, JSON.stringify(activeOpenRes.body));

    const collForBatch = await api
      .post('/api/v1/collections/intake')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        customerId: farmerBatch.customerId,
        sessionId: batchSessId,
        milkCategory: 'COW',
        weightLiters: 10,
        fatPercentage: 4.0,
        snfPercentage: 8.5,
        deviceId: 'KIOSK-TEST-01',
        idempotencyKey: `mc-4g-${Date.now()}`,
      });
    assert.equal(collForBatch.status, 201, JSON.stringify(collForBatch.body));

    const batchRes = await api
      .post('/api/v1/payments/batches')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        billingPeriodStart: today,
        billingPeriodEnd: today,
        centerId: tenant.centerAId,
        customerIds: [farmerBatch.customerId],
        idempotencyKey: `batch-4g-${Date.now()}`,
      });
    assert.equal(batchRes.status, 201, JSON.stringify(batchRes.body));
    const batchId = batchRes.body.data.batchId;

    const appRes = await api
      .post(`/api/v1/payments/batches/${batchId}/approve`)
      .set('Authorization', `Bearer ${checker.token}`)
      .send({});
    assert.equal(appRes.status, 200);

    const exportRes = await api
      .post(`/api/v1/payments/batches/${batchId}/submit-union-bank`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        submissionType: 'BULK_FILE_EXPORT',
        fileFormat: 'UNION_BANK_BULK_NEFT_CSV',
        debitAccountNumber: '382901010099887',
        idempotencyKey: `ub-export-${Date.now()}`,
      });
    assert.equal(exportRes.status, 200, JSON.stringify(exportRes.body));
    assert.equal(exportRes.body.data.status, 'FILE_READY');

    const batchRow = await tenant.tenantDb.query(
      `SELECT status FROM payment_batches WHERE id = $1 LIMIT 1;`,
      [batchId]
    );
    assert.equal(batchRow.rows[0].status, 'FILE_EXPORTED');

    const markRes = await api
      .post(`/api/v1/payments/batches/${batchId}/mark-submitted`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ bankAcknowledgementRef: 'UBI-PORTAL-ACK-01' });
    assert.equal(markRes.status, 200);
    assert.equal(markRes.body.data.status, 'SUBMITTED_TO_BANK');
  }));

  it('Metrics HTTP 429: metrics endpoint works cleanly across tenants, enforces Retry-After on burst limit, and blocks unauthenticated callers', async () => withTestClock(TEST_MORNING_CLOCK, async () => {
    const metricsRes = await api
      .get(`/api/v1/dairy-admin/metrics?businessDate=${today}`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(metricsRes.status, 200, JSON.stringify(metricsRes.body));
    assert.equal(metricsRes.body.data.organizationId, tenant.orgId);

    const unauthRes = await api.get(`/api/v1/dairy-admin/metrics?businessDate=${today}`);
    assert.equal(unauthRes.status, 401);

    // Verify rate limiter behavior (3 reqs allowed, 4th returns 429 + Retry-After header & JSON retryAfterSeconds)
    const testApp = express();
    const strictLimiter = createTelemetryRateLimiter({ windowMs: 60000, limit: 3 });
    testApp.get('/metrics', (req, _res, next) => {
      req.user = { userId: tenant.adminId, organizationId: tenant.orgId };
      next();
    }, strictLimiter, (_req, res) => {
      res.json({ success: true, data: { ok: true } });
    });

    const tAgent = request(testApp);
    for (let i = 0; i < 3; i++) {
      const ok = await tAgent.get('/metrics');
      assert.equal(ok.status, 200);
    }
    const limited = await tAgent.get('/metrics');
    assert.equal(limited.status, 429);
    assert.equal(limited.headers['retry-after'], '60');
    assert.equal(limited.body.error.code, 'RATE_LIMIT_EXCEEDED');
    assert.equal(limited.body.error.details.retryAfterSeconds, 60);
  }));
});
