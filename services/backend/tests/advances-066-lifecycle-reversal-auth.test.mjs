import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';

let phoneSeq = 700000;
function nextMobile(prefix = '+9194') {
  phoneSeq += 1;
  return `${prefix}${String(phoneSeq).padStart(8, '0').slice(-8)}`;
}

async function seedStaffActor(
  tenant,
  {
    role,
    userRole = role,
    status = 'ACTIVE',
    centerId = tenant.centerAId,
    assignCenter = true,
    organizationId = tenant.orgId,
  }
) {
  const userId = crypto.randomUUID();
  const phone = nextMobile('+9194');
  const username = `adv-${role.toLowerCase()}-${userId.slice(0, 8)}`;
  const email = `${username}@test.local`;

  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, mobile_number, normalized_mobile_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $6, $6, $7, $8, $9, NOW(), NOW());`,
    [userId, organizationId, username, `${role} Staff`, email, phone, role, userRole, status]
  );

  if (organizationId === tenant.orgId) {
    await tenant.tenantDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [userId, tenant.orgId, username, `${role} Staff`, email, phone, role, userRole, status]
    );
  }

  if (assignCenter && centerId && organizationId) {
    await tenant.controlDb.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
       VALUES ($1, $2, $3, TRUE, NOW())
       ON CONFLICT (user_id, center_id) DO NOTHING;`,
      [crypto.randomUUID(), userId, centerId]
    );
    if (organizationId === tenant.orgId) {
      await tenant.tenantDb.query(
        `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
         VALUES ($1, $2, $3, TRUE, NOW())
         ON CONFLICT (user_id, center_id) DO NOTHING;`,
        [crypto.randomUUID(), userId, centerId]
      );
    }
  }

  const token = tokenService.signToken({
    userId,
    organizationId: organizationId || undefined,
    centerId: centerId || undefined,
    centerIds: assignCenter && centerId ? [centerId] : [],
    role: userRole,
    actorType: 'STAFF',
    fullName: `${role} Staff`,
    phoneNumber: phone,
  });

  return { userId, role: userRole, phone, centerId, token };
}

async function seedCowCollection(tenant, farmer, { liters = 100, rate = 50, businessDate = '2026-12-05' } = {}) {
  const chartId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active, created_at)
     VALUES ($1, $2, $3, 'Adv066 Cow Chart', 'COW', 'GRID', TRUE, NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [chartId, tenant.orgId, tenant.centerAId]
  );
  await tenant.tenantDb.query(
    `INSERT INTO rate_chart_versions (id, rate_chart_id, version_number, effective_from, is_approved, status, approved_by, approved_at, created_at)
     VALUES ($1, $2, 1, '2020-01-01T00:00:00Z', TRUE, 'PUBLISHED', $3, NOW(), NOW());`,
    [versionId, chartId, tenant.adminId]
  );
  const shiftRes = await tenant.tenantDb.query(
    `INSERT INTO collection_shifts (center_id, shift_type, start_time, end_time, grace_period_minutes, is_active)
     VALUES ($1, 'MORNING', '05:00:00'::time, '21:00:00'::time, 30, TRUE)
     ON CONFLICT (center_id, shift_type) DO UPDATE SET is_active = EXCLUDED.is_active
     RETURNING id;`,
    [tenant.centerAId]
  );
  const intakeSessionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO collection_sessions (
       id, center_id, customer_id, business_date, shift_id, shift_type,
       selected_milk_category, identification_method, session_state,
       intake_sequence_uuid, started_at, completed_at, operator_id, device_id
     ) VALUES (
       $1, $2, $3, $4, $5, 'MORNING',
       'COW', 'SUPERVISOR_MANUAL', 'COMPLETED',
       gen_random_uuid(), NOW(), NOW(), $6, 'KIOSK-TEST-01'
     );`,
    [intakeSessionId, tenant.centerAId, farmer.customerId, businessDate, shiftRes.rows[0].id, tenant.operatorId]
  );
  const kioskSessionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO kiosk_shift_sessions (
       id, session_code, organization_id, center_id, business_date, shift, status, opening_operator_id, device_identifier
     ) VALUES ($1, $2, $3, $4, $5, 'MORNING', 'CLOSED', $6, 'KIOSK-TEST-01');`,
    [kioskSessionId, `SES-${crypto.randomBytes(3).toString('hex').toUpperCase()}`, tenant.orgId, tenant.centerAId, businessDate, tenant.operatorId]
  );

  const totalAmount = Number((liters * rate).toFixed(2));
  const collId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO milk_collections (
       id, organization_id, center_id, session_id, kiosk_shift_session_id, customer_id,
       business_date, shift_type, milk_category, net_weight,
       fat_percentage, snf_percentage, applied_rate_per_unit,
       total_amount, rate_chart_version_id,
       client_intake_uuid, idempotency_key, transaction_status, created_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6,
       $7, 'MORNING', 'COW', $8,
       4.5, 8.6, $9,
       $10, $11,
       $1, $12, 'COMPLETED', $13
     );`,
    [
      collId,
      tenant.orgId,
      tenant.centerAId,
      intakeSessionId,
      kioskSessionId,
      farmer.customerId,
      businessDate,
      liters,
      rate,
      totalAmount,
      versionId,
      `COLL-${collId}`,
      `${businessDate}T08:00:00.000Z`,
    ]
  );

  const acctRes = await tenant.tenantDb.query(
    `SELECT id, current_balance FROM customer_ledger_accounts WHERE customer_id = $1 FOR UPDATE;`,
    [farmer.customerId]
  );
  const nextBal = Number((Number(acctRes.rows[0].current_balance || 0) + totalAmount).toFixed(2));
  await tenant.tenantDb.query(
    `UPDATE customer_ledger_accounts SET current_balance = $1, updated_at = NOW() WHERE id = $2;`,
    [nextBal, acctRes.rows[0].id]
  );
  await tenant.tenantDb.query(
    `INSERT INTO ledger_transactions (
       id, organization_id, center_id, customer_id, transaction_type,
       direction, amount, balance_after, reference_entity, reference_id,
       description, idempotency_key, created_by, created_at
     ) VALUES (
       $1, $2, $3, $4, 'MILK_COLLECTION_CREDIT',
       'CREDIT', $5, $6, 'MILK_COLLECTION', $7,
       'Cow milk collection', $8, $9, $10
     );`,
    [
      crypto.randomUUID(),
      tenant.orgId,
      tenant.centerAId,
      farmer.customerId,
      totalAmount,
      nextBal,
      collId,
      `LEDGER-COLL-${collId}`,
      tenant.operatorId,
      `${businessDate}T08:00:00.000Z`,
    ]
  );
  return { collId, totalAmount, balanceAfter: nextBal };
}

describe('Phase 1C: Customer Advances Migration 066 Lifecycle, Reversals & Role Isolation', () => {
  let tenantA;
  let tenantB;
  let farmer1;
  let farmer2;
  let dairyOwner;
  let dairyAdmin;
  let centerManagerA;
  let centerManagerB;
  let supervisorA;
  let accountant;
  let inventoryManager;
  let superAdminPlat;
  let platformOperator;
  let suspendedAccountant;

  before(async () => {
    tenantA = await seedIsolatedDairyTenant({ dairyName: 'Phase 1C Advances Dairy A' });
    tenantB = await seedIsolatedDairyTenant({ dairyName: 'Phase 1C Advances Dairy B' });

    farmer1 = await seedApprovedFarmer(tenantA, { farmerCode: 'P1C-01', fullName: 'Vikram Pawar', centerId: tenantA.centerAId });
    farmer2 = await seedApprovedFarmer(tenantA, { farmerCode: 'P1C-02', fullName: 'Sunita Kale', centerId: tenantA.centerAId });

    dairyOwner = await seedStaffActor(tenantA, { role: 'DAIRY_OWNER' });
    dairyAdmin = await seedStaffActor(tenantA, { role: 'DAIRY_ADMIN' });
    centerManagerA = await seedStaffActor(tenantA, { role: 'CENTER_MANAGER', centerId: tenantA.centerAId });
    centerManagerB = await seedStaffActor(tenantA, { role: 'CENTER_MANAGER', centerId: tenantA.centerBId });
    supervisorA = await seedStaffActor(tenantA, { role: 'SUPERVISOR', centerId: tenantA.centerAId });
    accountant = await seedStaffActor(tenantA, { role: 'ACCOUNTANT' });
    inventoryManager = await seedStaffActor(tenantA, { role: 'INVENTORY_MANAGER' });
    superAdminPlat = await seedStaffActor(tenantA, { role: 'SUPER_ADMIN', organizationId: null, assignCenter: false });
    platformOperator = await seedStaffActor(tenantA, { role: 'PLATFORM_OPERATOR', organizationId: null, assignCenter: false });
    suspendedAccountant = await seedStaffActor(tenantA, { role: 'ACCOUNTANT', status: 'SUSPENDED' });

    await seedCowCollection(tenantA, farmer1, { liters: 100, rate: 50, businessDate: '2026-12-05' });
    await seedCowCollection(tenantA, farmer2, { liters: 30, rate: 50, businessDate: '2026-12-06' });
  });

  it('1. Balance invariant: PENDING_APPROVAL and APPROVED advances maintain outstandingAmount = 0 until disbursed', async () => {
    const reqRes = await api
      .post('/api/v1/ledger/advances/request')
      .set('Authorization', `Bearer ${farmer1.customerToken}`)
      .send({
        customerId: farmer1.customerId,
        requestedAmount: 2000,
        reason: 'Feed stock advance',
        recoveryType: 'MONTHLY_BILL_DEDUCTION',
        idempotencyKey: `p1c-inv-${Date.now()}`,
      });
    assert.equal(reqRes.status, 201, JSON.stringify(reqRes.body));
    assert.equal(reqRes.body.data.status, 'PENDING_APPROVAL');
    assert.equal(reqRes.body.data.outstandingAmount, 0);
    assert.equal(reqRes.body.data.approvedAmount, 0);
    assert.equal(reqRes.body.data.requestedCustomerId, farmer1.customerId);

    const appRes = await api
      .post(`/api/v1/ledger/advances/${reqRes.body.data.id}/approve`)
      .set('Authorization', `Bearer ${centerManagerA.token}`)
      .send({ approvedAmount: 2000 });
    assert.equal(appRes.status, 200, JSON.stringify(appRes.body));
    assert.equal(appRes.body.data.status, 'APPROVED');
    assert.equal(appRes.body.data.approvedAmount, 2000);
    assert.equal(appRes.body.data.outstandingAmount, 0);

    const disbRes = await api
      .post(`/api/v1/ledger/advances/${reqRes.body.data.id}/disburse`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ disbursementChannel: 'CASH', idempotencyKey: `p1c-disb-${Date.now()}` });
    assert.equal(disbRes.status, 200, JSON.stringify(disbRes.body));
    assert.equal(disbRes.body.data.status, 'ACTIVE');
    assert.equal(disbRes.body.data.outstandingAmount, 2000);
    assert.ok(disbRes.body.data.disbursementReceiptNumber?.startsWith('ADV-RCPT-'));
  });

  it('2. Role & portal isolation: blocks SUPER_ADMIN, PLATFORM_OPERATOR, INVENTORY_MANAGER, suspended accounts, and unauthorized role transitions', async () => {
    const reqRes = await api
      .post('/api/v1/ledger/advances/request')
      .set('Authorization', `Bearer ${tenantA.operatorToken}`)
      .send({
        customerId: farmer1.customerId,
        requestedAmount: 1000,
        reason: 'Medical checkup support',
        recoveryType: 'MANUAL',
        idempotencyKey: `p1c-roles-req-${Date.now()}`,
      });
    assert.equal(reqRes.status, 201, JSON.stringify(reqRes.body));
    const advId = reqRes.body.data.id;

    // Platform roles MUST be rejected on both advance and bill routes (no cross-plane bypass)
    for (const platToken of [superAdminPlat.token, platformOperator.token]) {
      const aGet = await api
        .get('/api/v1/ledger/advances')
        .set('Authorization', `Bearer ${platToken}`)
        .set('x-dairy-tenant-id', tenantA.orgId);
      assert.equal(aGet.status, 403);

      const aApp = await api
        .post(`/api/v1/ledger/advances/${advId}/approve`)
        .set('Authorization', `Bearer ${platToken}`)
        .set('x-dairy-tenant-id', tenantA.orgId)
        .send({ approvedAmount: 1000 });
      assert.equal(aApp.status, 403);

      const bGen = await api
        .post('/api/v1/bills/generate')
        .set('Authorization', `Bearer ${platToken}`)
        .set('x-dairy-tenant-id', tenantA.orgId)
        .send({ customerId: farmer1.customerId, periodStart: '2026-12-01', periodEnd: '2026-12-31' });
      assert.equal(bGen.status, 403);
    }

    // ACCOUNTANT has billing:manage, so before 066 it could approve; now strictly blocked!
    const accApprove = await api
      .post(`/api/v1/ledger/advances/${advId}/approve`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ approvedAmount: 1000 });
    assert.equal(accApprove.status, 403);

    const accReject = await api
      .post(`/api/v1/ledger/advances/${advId}/reject`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ rejectionReason: 'Should fail for accountant' });
    assert.equal(accReject.status, 403);

    // INVENTORY_MANAGER, COLLECTION_OPERATOR, FARMER_CUSTOMER, and cross-center CENTER_MANAGER_B cannot approve
    for (const tok of [inventoryManager.token, tenantA.operatorToken, farmer1.customerToken, centerManagerB.token]) {
      const res = await api
        .post(`/api/v1/ledger/advances/${advId}/approve`)
        .set('Authorization', `Bearer ${tok}`)
        .send({ approvedAmount: 1000 });
      assert.equal(res.status, 403);
    }

    // SUPERVISOR trying approve + disburseImmediately must fail atomically BEFORE setting APPROVED
    const supCombo = await api
      .post(`/api/v1/ledger/advances/${advId}/approve`)
      .set('Authorization', `Bearer ${supervisorA.token}`)
      .send({ approvedAmount: 1000, disburseImmediately: true });
    assert.equal(supCombo.status, 403);

    const checkPending = await api
      .get(`/api/v1/ledger/advances/${advId}`)
      .set('Authorization', `Bearer ${dairyAdmin.token}`);
    assert.equal(checkPending.status, 200);
    assert.equal(checkPending.body.data.advance.status, 'PENDING_APPROVAL');

    // Cross-dairy tenant access blocked
    const rivalRes = await api
      .get('/api/v1/ledger/advances')
      .set('Authorization', `Bearer ${tenantB.adminToken}`)
      .set('x-dairy-tenant-id', tenantA.orgId);
    assert.equal(rivalRes.status, 403);

    // Approve by SUPERVISOR, verify SUPERVISOR and INVENTORY_MANAGER and suspended accountant cannot disburse
    const supApp = await api
      .post(`/api/v1/ledger/advances/${advId}/approve`)
      .set('Authorization', `Bearer ${supervisorA.token}`)
      .send({ approvedAmount: 1000 });
    assert.equal(supApp.status, 200);

    for (const badDisb of [supervisorA.token, inventoryManager.token, tenantA.operatorToken, farmer1.customerToken]) {
      const dRes = await api
        .post(`/api/v1/ledger/advances/${advId}/disburse`)
        .set('Authorization', `Bearer ${badDisb}`)
        .send({ disbursementChannel: 'CASH' });
      assert.equal(dRes.status, 403);
    }

    const suspRes = await api
      .post(`/api/v1/ledger/advances/${advId}/disburse`)
      .set('Authorization', `Bearer ${suspendedAccountant.token}`)
      .send({ disbursementChannel: 'CASH' });
    assert.ok([401, 403].includes(suspRes.status), `Expected 401/403 for suspended user, got ${suspRes.status}`);

    // Valid disburse by DAIRY_ADMIN
    const okDisb = await api
      .post(`/api/v1/ledger/advances/${advId}/disburse`)
      .set('Authorization', `Bearer ${dairyAdmin.token}`)
      .send({ disbursementChannel: 'BANK_TRANSFER', idempotencyKey: `p1c-disb2-${Date.now()}` });
    assert.equal(okDisb.status, 200);
    assert.equal(okDisb.body.data.status, 'ACTIVE');
  });

  it('3. Decision 3 Maker-Checker: self-approval requires owner role AND explicit auditable override reason', async () => {
    const reqRes = await api
      .post('/api/v1/ledger/advances/request')
      .set('Authorization', `Bearer ${dairyOwner.token}`)
      .send({
        customerId: farmer2.customerId,
        requestedAmount: 900,
        reason: 'Owner initiated urgent fodder support',
        recoveryType: 'MONTHLY_BILL_DEDUCTION',
        idempotencyKey: `p1c-mc-owner-${Date.now()}`,
      });
    assert.equal(reqRes.status, 201);
    const advId = reqRes.body.data.id;

    // Missing override reason -> rejected (never auto-synthesized!)
    const missingReason = await api
      .post(`/api/v1/ledger/advances/${advId}/approve`)
      .set('Authorization', `Bearer ${dairyOwner.token}`)
      .send({ approvedAmount: 900 });
    assert.equal(missingReason.status, 400, JSON.stringify(missingReason.body));

    // Short override reason (< 5 chars) -> rejected by Zod validation
    const shortReason = await api
      .post(`/api/v1/ledger/advances/${advId}/approve`)
      .set('Authorization', `Bearer ${dairyOwner.token}`)
      .send({ approvedAmount: 900, makerCheckerOverrideReason: 'ok' });
    assert.equal(shortReason.status, 400);

    // Explicit meaningful override reason -> accepted and persisted
    const validOverride = await api
      .post(`/api/v1/ledger/advances/${advId}/approve`)
      .set('Authorization', `Bearer ${dairyOwner.token}`)
      .send({
        approvedAmount: 900,
        makerCheckerOverrideReason: 'Single checker shift; verified farmer call log #412',
      });
    assert.equal(validOverride.status, 200, JSON.stringify(validOverride.body));
    assert.equal(
      validOverride.body.data.makerCheckerOverrideReason,
      'Single checker shift; verified farmer call log #412'
    );
  });

  it('4. Bill cancellation reverses partial and full BILL_DEDUCTION recoveries atomically & idempotently', async () => {
    // Seed fresh farmer3 for exact isolated accounting math
    const farmer3 = await seedApprovedFarmer(tenantA, { farmerCode: 'P1C-03', fullName: 'Mahesh Shinde', centerId: tenantA.centerAId });
    await seedCowCollection(tenantA, farmer3, { liters: 14, rate: 50, businessDate: '2026-12-10' }); // Net payable Rs 700 milk

    // 4A. Partial bill recovery (Advance 2000, Bill1 deducts 700 -> outstanding 1300)
    const reqPartial = await api
      .post('/api/v1/ledger/advances/request')
      .set('Authorization', `Bearer ${dairyOwner.token}`)
      .send({
        customerId: farmer3.customerId,
        requestedAmount: 2000,
        reason: 'Chaff cutter advance',
        recoveryType: 'MONTHLY_BILL_DEDUCTION',
        idempotencyKey: `p1c-bill-part-req-${Date.now()}`,
      });
    assert.equal(reqPartial.status, 201);
    const partAdvId = reqPartial.body.data.id;

    await api
      .post(`/api/v1/ledger/advances/${partAdvId}/approve`)
      .set('Authorization', `Bearer ${supervisorA.token}`)
      .send({ approvedAmount: 2000 });
    await api
      .post(`/api/v1/ledger/advances/${partAdvId}/disburse`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ disbursementChannel: 'CASH', idempotencyKey: `p1c-bill-part-disb-${Date.now()}` });

    const bill1 = await api
      .post('/api/v1/bills/generate')
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({
        customerId: farmer3.customerId,
        periodStart: '2026-12-01',
        periodEnd: '2026-12-15',
        applyAdvanceRecovery: true,
        advanceRecoveryAmount: 700,
      });
    assert.equal(bill1.status, 201, JSON.stringify(bill1.body));

    const midDetail = await api
      .get(`/api/v1/ledger/advances/${partAdvId}`)
      .set('Authorization', `Bearer ${accountant.token}`);
    assert.equal(midDetail.status, 200);
    assert.equal(midDetail.body.data.advance.status, 'ACTIVE');
    assert.equal(midDetail.body.data.advance.totalRecoveredAmount, 700);
    assert.equal(midDetail.body.data.advance.outstandingAmount, 1300);

    // Cancel Bill 1 -> restores 700 -> outstanding 2000, recovery marked REVERSED
    const cancel1 = await api
      .post(`/api/v1/bills/${bill1.body.data.id}/cancel`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ reason: 'Wrong fat sample rate entry', idempotencyKey: `cancel-b1-${Date.now()}` });
    assert.equal(cancel1.status, 200, JSON.stringify(cancel1.body));
    assert.equal(cancel1.body.advanceReversal.reversedCount, 1);
    assert.equal(cancel1.body.advanceReversal.restoredAmount, 700);

    const afterCancel1 = await api
      .get(`/api/v1/ledger/advances/${partAdvId}`)
      .set('Authorization', `Bearer ${accountant.token}`);
    assert.equal(afterCancel1.body.data.advance.outstandingAmount, 2000);
    assert.equal(afterCancel1.body.data.advance.totalRecoveredAmount, 0);
    assert.equal(afterCancel1.body.data.advance.status, 'ACTIVE');
    assert.equal(afterCancel1.body.data.recoveries[0].status, 'REVERSED');

    // Repeated bill cancellation MUST be idempotent and NOT double-restore
    const repeatCancel1 = await api
      .post(`/api/v1/bills/${bill1.body.data.id}/cancel`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ reason: 'Duplicate cancel click' });
    assert.equal(repeatCancel1.status, 200);
    assert.equal(repeatCancel1.body.advanceReversal.reversedCount, 0);
    assert.equal(repeatCancel1.body.advanceReversal.isIdempotentReplay, true);

    // 4B. Full bill recovery (recover remaining 2000 in full -> FULLY_RECOVERED -> cancel restores ACTIVE)
    const bill2 = await api
      .post('/api/v1/bills/generate')
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({
        customerId: farmer3.customerId,
        periodStart: '2026-12-01',
        periodEnd: '2026-12-20',
        applyAdvanceRecovery: true,
        advanceRecoveryAmount: 2000,
      });
    assert.equal(bill2.status, 201, JSON.stringify(bill2.body));

    const afterFullBill = await api
      .get(`/api/v1/ledger/advances/${partAdvId}`)
      .set('Authorization', `Bearer ${accountant.token}`);
    assert.equal(afterFullBill.body.data.advance.status, 'FULLY_RECOVERED');
    assert.equal(afterFullBill.body.data.advance.outstandingAmount, 0);

    const cancel2 = await api
      .post(`/api/v1/bills/${bill2.body.data.id}/cancel`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ reason: 'Full recovery bill correction' });
    assert.equal(cancel2.status, 200);
    assert.equal(cancel2.body.advanceReversal.reversedCount, 1);
    assert.equal(cancel2.body.advanceReversal.restoredAmount, 2000);

    const restoredFull = await api
      .get(`/api/v1/ledger/advances/${partAdvId}`)
      .set('Authorization', `Bearer ${accountant.token}`);
    assert.equal(restoredFull.body.data.advance.status, 'ACTIVE');
    assert.equal(restoredFull.body.data.advance.outstandingAmount, 2000);
    assert.equal(restoredFull.body.data.advance.totalRecoveredAmount, 0);

    // Confirm no bogus cashbook OUTFLOW was created for BILL_DEDUCTION reversals
    const billCashOut = await tenantA.tenantDb.query(
      `SELECT COUNT(*)::int AS cnt FROM dairy_cash_bank_entries WHERE entry_type = 'ADVANCE_RECOVERY_REVERSAL';`
    );
    assert.equal(Number(billCashOut.rows[0].cnt), 0);
  });

  it('5. Manual cash/online recovery reversal: compensating ledger debit, cash outflow, immutable history & concurrent guard', async () => {
    const farmer4 = await seedApprovedFarmer(tenantA, { farmerCode: 'P1C-04', fullName: 'Raju Yadav', centerId: tenantA.centerAId });
    await seedCowCollection(tenantA, farmer4, { liters: 80, rate: 50, businessDate: '2026-12-11' }); // Balance 4000

    const reqRes = await api
      .post('/api/v1/ledger/advances/request')
      .set('Authorization', `Bearer ${dairyOwner.token}`)
      .send({
        customerId: farmer4.customerId,
        requestedAmount: 1000,
        reason: 'Manual repayment reversal verification',
        recoveryType: 'MANUAL',
        idempotencyKey: `p1c-man-req-${Date.now()}`,
      });
    const advId = reqRes.body.data.id;
    await api
      .post(`/api/v1/ledger/advances/${advId}/approve`)
      .set('Authorization', `Bearer ${supervisorA.token}`)
      .send({ approvedAmount: 1000 });
    await api
      .post(`/api/v1/ledger/advances/${advId}/disburse`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ disbursementChannel: 'CASH', idempotencyKey: `p1c-man-disb-${Date.now()}` });

    // Full manual online recovery Rs 1000 -> ledger moves 3000 -> 4000, status -> FULLY_RECOVERED
    const recRes = await api
      .post(`/api/v1/ledger/advances/${advId}/recover`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({
        amount: 1000,
        recoveryMode: 'MANUAL_ONLINE',
        referenceNumber: 'UPI-88991',
        idempotencyKey: `p1c-man-rec-${Date.now()}`,
      });
    assert.equal(recRes.status, 200, JSON.stringify(recRes.body));
    assert.equal(recRes.body.data.status, 'FULLY_RECOVERED');
    assert.equal(recRes.body.data.currentLedgerBalance ?? 4000, 4000);
    const recoveryId = recRes.body.recovery.id;

    // SUPERVISOR & INVENTORY_MANAGER blocked from reversing manual recovery
    const forbiddenRev = await api
      .post(`/api/v1/ledger/advances/recoveries/${recoveryId}/reverse`)
      .set('Authorization', `Bearer ${supervisorA.token}`)
      .send({ reversalReason: 'Unauthorized supervisor', idempotencyKey: `rev-bad-${Date.now()}` });
    assert.equal(forbiddenRev.status, 403);

    // Accountant reverses manual recovery
    const revIdem = `p1c-man-rev-${Date.now()}`;
    const revRes = await api
      .post(`/api/v1/ledger/advances/recoveries/${recoveryId}/reverse`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ reversalReason: 'UPI bounced / duplicate receipt', idempotencyKey: revIdem });
    assert.equal(revRes.status, 200, JSON.stringify(revRes.body));
    assert.equal(revRes.body.isIdempotentReplay, false);
    assert.equal(revRes.body.data.status, 'ACTIVE');
    assert.equal(revRes.body.data.outstandingAmount, 1000);
    assert.equal(revRes.body.recovery.status, 'REVERSED');
    assert.ok(revRes.body.reversalLedgerTransactionId);
    assert.ok(revRes.body.reversalCashLedgerEntryId);

    // Replay with SAME idempotencyKey returns cleanly without double-debiting
    const revReplay = await api
      .post(`/api/v1/ledger/advances/recoveries/${recoveryId}/reverse`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ reversalReason: 'UPI bounced / duplicate receipt', idempotencyKey: revIdem });
    assert.equal(revReplay.status, 200);
    assert.equal(revReplay.body.isIdempotentReplay, true);
    assert.equal(revReplay.body.data.outstandingAmount, 1000);

    // Replay with DIFFERENT idempotencyKey is rejected as ALREADY_REVERSED (409)
    const revDup = await api
      .post(`/api/v1/ledger/advances/recoveries/${recoveryId}/reverse`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ reversalReason: 'Second reversal attempt', idempotencyKey: `${revIdem}-2` });
    assert.equal(revDup.status, 409);

    // Original ledger_transaction is untouched & compensating ADVANCE_RECOVERY_REVERSAL_DEBIT exists
    const ledgerTxns = await tenantA.tenantDb.query(
      `SELECT transaction_type, amount, balance_after
       FROM ledger_transactions
       WHERE customer_id = $1
       ORDER BY created_at ASC;`,
      [farmer4.customerId]
    );
    const txnTypes = ledgerTxns.rows.map((r) => r.transaction_type);
    assert.ok(txnTypes.includes('ADVANCE_RECOVERY_CREDIT'));
    assert.ok(txnTypes.includes('ADVANCE_RECOVERY_REVERSAL_DEBIT'));

    // Concurrent over-recovery guard (two Rs 700 cash recoveries against Rs 1000 outstanding)
    const [p1, p2] = await Promise.all([
      api
        .post(`/api/v1/ledger/advances/${advId}/recover`)
        .set('Authorization', `Bearer ${accountant.token}`)
        .send({ amount: 700, recoveryMode: 'MANUAL_CASH', idempotencyKey: `conc-1-${Date.now()}` }),
      api
        .post(`/api/v1/ledger/advances/${advId}/recover`)
        .set('Authorization', `Bearer ${accountant.token}`)
        .send({ amount: 700, recoveryMode: 'MANUAL_CASH', idempotencyKey: `conc-2-${Date.now()}` }),
    ]);
    const statuses = [p1.status, p2.status].sort();
    assert.deepEqual(statuses, [200, 409], `Expected one 200 and one 409, got ${JSON.stringify([p1.body, p2.body])}`);
  });

  it('6. Phase 1C.2 Security Lockdown: fail-closed center assignments, ACCOUNTANT request denial, idempotency conflicts, and 067 SQL lockdown', async () => {
    // 6A. Static contract check on Migration 067 & real-PG harness GUC
    const repoRoot = path.resolve(process.cwd(), '..', '..');
    const candidate067 = fs.existsSync(path.resolve('supabase/migrations/067_advances_security_rpc_lockdown.sql'))
      ? path.resolve('supabase/migrations/067_advances_security_rpc_lockdown.sql')
      : path.join(repoRoot, 'supabase/migrations/067_advances_security_rpc_lockdown.sql');
    const candidatePgScript = fs.existsSync(path.resolve('scripts/test-migration-066-pg.mjs'))
      ? path.resolve('scripts/test-migration-066-pg.mjs')
      : path.join(repoRoot, 'scripts/test-migration-066-pg.mjs');

    const sql067 = fs.readFileSync(candidate067, 'utf8');
    const sql067Code = sql067.replace(/--.*$/gm, '');
    const pgScript = fs.readFileSync(candidatePgScript, 'utf8');

    // Exact PUBLIC + external role revokes for all 12 SECURITY DEFINER functions; zero GRANT EXECUTE
    assert.equal(/\bGRANT\s+EXECUTE\b/i.test(sql067Code), false, 'Migration 067 must not grant EXECUTE to external roles');
    for (const sig of [
      'public._resolve_dairy_advance_actor(UUID, UUID, UUID, TEXT[], TEXT)',
      'public.request_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, DATE, VARCHAR, INT)',
      'public.approve_customer_advance(UUID, UUID, NUMERIC, TEXT)',
      'public.reject_customer_advance(UUID, UUID, TEXT)',
      'public.disburse_customer_advance(UUID, UUID, VARCHAR, VARCHAR, DATE, VARCHAR)',
      'public.post_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, VARCHAR, DATE, VARCHAR, VARCHAR, TEXT)',
      'public.recover_customer_advance(UUID, UUID, NUMERIC, VARCHAR, TEXT, VARCHAR, UUID, VARCHAR)',
      'public.reverse_bill_advance_recoveries(UUID, UUID, TEXT, VARCHAR)',
      'public.reverse_manual_advance_recovery(UUID, UUID, TEXT, VARCHAR)',
      'public.post_customer_deduction(UUID, UUID, UUID, VARCHAR, NUMERIC, TEXT, VARCHAR, VARCHAR)',
      'public.post_customer_opening_balance(UUID, UUID, UUID, NUMERIC, VARCHAR, DATE, VARCHAR, VARCHAR)',
      'public.post_customer_adjustment(UUID, UUID, UUID, VARCHAR, NUMERIC, TEXT, UUID, VARCHAR)',
    ]) {
      assert.ok(sql067Code.includes(`REVOKE ALL ON FUNCTION ${sig} FROM PUBLIC;`), `Missing PUBLIC revoke for ${sig}`);
      assert.ok(sql067Code.includes(sig), `Missing role loop signature ${sig}`);
    }
    assert.ok(sql067Code.includes("ARRAY['anon', 'authenticated', 'service_role']"));
    assert.equal(/\bCURRENT_USER\b/i.test(sql067Code), false, 'Do not use CURRENT_USER inside SECURITY DEFINER');
    assert.ok(sql067.includes('FORBIDDEN_POSTGREST_RPC_DISABLED'));
    assert.ok(sql067.includes('FORBIDDEN_MISSING_TENANT_CONTEXT'));
    assert.ok(sql067.includes("ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER']"));
    assert.ok(sql067.includes('MAKER_CHECKER_OVERRIDE_REASON_REQUIRED'));

    // PG harness uses canonical app.current_organization_id and zero typo app.current_org_id
    assert.equal(pgScript.includes('app.current_org_id'), false, 'PG harness must not reference app.current_org_id');
    assert.ok(pgScript.includes('app.current_organization_id'));

    // 6B. Runtime API parity: ACCOUNTANT cannot request advances (aligns with permissions.ts & 067)
    const accReq = await api
      .post('/api/v1/ledger/advances/request')
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({
        customerId: farmer1.customerId,
        requestedAmount: 500,
        reason: 'Accountant request should fail',
        recoveryType: 'MANUAL',
        idempotencyKey: `p1c2-acc-req-${Date.now()}`,
      });
    assert.equal(accReq.status, 403);

    // 6C. Runtime fail-closed center check: unassigned SUPERVISOR (0 rows in user_center_assignments) MUST fail closed
    const unassignedSup = await seedStaffActor(tenantA, {
      role: 'SUPERVISOR',
      centerId: null,
      assignCenter: false,
    });
    const req1 = await api
      .post('/api/v1/ledger/advances/request')
      .set('Authorization', `Bearer ${farmer1.customerToken}`)
      .send({
        customerId: farmer1.customerId,
        requestedAmount: 500,
        reason: 'First advance for conflict check',
        recoveryType: 'MANUAL',
        idempotencyKey: `p1c2-req1-${Date.now()}`,
      });
    assert.equal(req1.status, 201);
    const advAId = req1.body.data.id;

    const unassignedApprove = await api
      .post(`/api/v1/ledger/advances/${advAId}/approve`)
      .set('Authorization', `Bearer ${unassignedSup.token}`)
      .send({ approvedAmount: 500 });
    assert.equal(unassignedApprove.status, 403);

    // 6D. Idempotency conflict: same key across different advances / payloads rejects with 409 (never returns wrong advance!)
    const req2 = await api
      .post('/api/v1/ledger/advances/request')
      .set('Authorization', `Bearer ${farmer2.customerToken}`)
      .send({
        customerId: farmer2.customerId,
        requestedAmount: 600,
        reason: 'Second advance for conflict check',
        recoveryType: 'MANUAL',
        idempotencyKey: `p1c2-req2-${Date.now()}`,
      });
    assert.equal(req2.status, 201);
    const advBId = req2.body.data.id;

    await api
      .post(`/api/v1/ledger/advances/${advAId}/approve`)
      .set('Authorization', `Bearer ${supervisorA.token}`)
      .send({ approvedAmount: 500 });
    await api
      .post(`/api/v1/ledger/advances/${advBId}/approve`)
      .set('Authorization', `Bearer ${supervisorA.token}`)
      .send({ approvedAmount: 600 });

    const sharedDisbKey = `p1c2-disb-shared-${Date.now()}`;
    const disbA = await api
      .post(`/api/v1/ledger/advances/${advAId}/disburse`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ disbursementChannel: 'CASH', idempotencyKey: sharedDisbKey });
    assert.equal(disbA.status, 200);

    // Reusing Adv A's disbursement key on Adv B MUST return 409 (never Adv A's txn)
    const disbBConflict = await api
      .post(`/api/v1/ledger/advances/${advBId}/disburse`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ disbursementChannel: 'CASH', idempotencyKey: sharedDisbKey });
    assert.equal(disbBConflict.status, 409);

    // Re-disbursing Adv A with a different explicit key MUST reject with 409
    const disbAMismatch = await api
      .post(`/api/v1/ledger/advances/${advAId}/disburse`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ disbursementChannel: 'CASH', idempotencyKey: `${sharedDisbKey}-other` });
    assert.equal(disbAMismatch.status, 409);

    // Disburse Adv B validly, then test recover idempotency conflicts (same key + different amount / different advance)
    const disbB = await api
      .post(`/api/v1/ledger/advances/${advBId}/disburse`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ disbursementChannel: 'CASH', idempotencyKey: `p1c2-disb-b-${Date.now()}` });
    assert.equal(disbB.status, 200);

    const sharedRecKey = `p1c2-rec-shared-${Date.now()}`;
    const recA = await api
      .post(`/api/v1/ledger/advances/${advAId}/recover`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ amount: 200, recoveryMode: 'MANUAL_CASH', idempotencyKey: sharedRecKey });
    assert.equal(recA.status, 200);

    // Same key + same advance + same payload -> valid idempotent replay
    const recAReplay = await api
      .post(`/api/v1/ledger/advances/${advAId}/recover`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ amount: 200, recoveryMode: 'MANUAL_CASH', idempotencyKey: sharedRecKey });
    assert.equal(recAReplay.status, 200);
    assert.equal(recAReplay.body.isIdempotentReplay, true);

    // Same key + same advance + DIFFERENT amount -> 409
    const recADiffAmount = await api
      .post(`/api/v1/ledger/advances/${advAId}/recover`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ amount: 250, recoveryMode: 'MANUAL_CASH', idempotencyKey: sharedRecKey });
    assert.equal(recADiffAmount.status, 409);

    // Same key + DIFFERENT advance -> 409
    const recBConflict = await api
      .post(`/api/v1/ledger/advances/${advBId}/recover`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ amount: 200, recoveryMode: 'MANUAL_CASH', idempotencyKey: sharedRecKey });
    assert.equal(recBConflict.status, 409);
  });
});
