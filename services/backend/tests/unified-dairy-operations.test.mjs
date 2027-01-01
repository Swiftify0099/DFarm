import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { formatDateInTimeZone, DEFAULT_DAIRY_TIMEZONE } from '@dfarm/shared-types';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';

const TODAY_IST = formatDateInTimeZone(new Date(), DEFAULT_DAIRY_TIMEZONE);
const REPORT_TO_DATE = TODAY_IST > '2026-12-31' ? TODAY_IST : '2026-12-31';

async function seedStaffUser(tenant, role, fullName, { assignCenter = true } = {}) {
  const userId = crypto.randomUUID();
  const uname = `${role.toLowerCase()}-${crypto.randomBytes(2).toString('hex')}`;
  const phone = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;

  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7, 'ACTIVE', NOW(), NOW());`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone, role]
  );
  if (assignCenter) {
    await tenant.controlDb.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
       VALUES ($1, $2, $3, TRUE, NOW());`,
      [crypto.randomUUID(), userId, tenant.centerAId]
    );
  }

  await tenant.tenantDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE', NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone, role]
  );
  if (assignCenter) {
    await tenant.tenantDb.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
       VALUES ($1, $2, $3, TRUE, NOW())
       ON CONFLICT (user_id, center_id) DO NOTHING;`,
      [crypto.randomUUID(), userId, tenant.centerAId]
    );
  }

  const token = tokenService.signToken({
    userId,
    organizationId: tenant.orgId,
    ...(assignCenter ? { centerId: tenant.centerAId } : {}),
    role,
    actorType: 'STAFF',
    fullName,
    phoneNumber: phone,
  });

  return { userId, role, fullName, phone, token };
}

async function seedCowCollectionAndLedger(tenant, farmer, { liters = 20, fat = 4.2, snf = 8.5, rate = 45.0, businessDate = '2026-12-10' } = {}) {
  const chartId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active, created_at)
     VALUES ($1, $2, $3, 'Unified Test Cow Chart', 'COW', 'GRID', TRUE, NOW())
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
  const shiftId = shiftRes.rows[0].id;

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
    [intakeSessionId, tenant.centerAId, farmer.customerId, businessDate, shiftId, tenant.operatorId]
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
      $9, $10, $11,
      $12, $13,
      $1, $14, 'COMPLETED', $15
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
      fat,
      snf,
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
      'Cow milk collection credit', $8, $9, $10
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

describe('Unified Dairy Operations Platform End-to-End Integration', () => {
  let tenant;
  let otherTenant;
  let farmer1;
  let farmer2;
  let supervisor;
  let accountant;
  let storekeeper;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({ dairyName: 'Sahyadri Unified Coop Dairy' });
    otherTenant = await seedIsolatedDairyTenant({ dairyName: 'Rival Dairy Tenant' });

    farmer1 = await seedApprovedFarmer(tenant, { farmerCode: 'U-101', fullName: 'Suresh Patil', milkCategory: 'COW' });
    farmer2 = await seedApprovedFarmer(tenant, { farmerCode: 'U-102', fullName: 'Anita Jadhav', milkCategory: 'COW' });

    supervisor = await seedStaffUser(tenant, 'SUPERVISOR', 'Rohan Supervisor');
    accountant = await seedStaffUser(tenant, 'ACCOUNTANT', 'Meena Accountant', { assignCenter: false });
    storekeeper = await seedStaffUser(tenant, 'INVENTORY_MANAGER', 'Kishor Storekeeper');

    await seedCowCollectionAndLedger(tenant, farmer1, { liters: 100, fat: 4.5, snf: 8.6, rate: 50.0, businessDate: '2026-12-05' });
    await seedCowCollectionAndLedger(tenant, farmer2, { liters: 40, fat: 3.8, snf: 8.1, rate: 42.0, businessDate: '2026-12-06' });
  });

  it('2.4 Advances Lifecycle: request, maker-checker approval, disbursement, cash recovery, over-recovery guard & farmer isolation', async () => {
    // Farmer1 requests Rs 2000 advance
    const reqRes = await api
      .post('/api/v1/ledger/advances/request')
      .set('Authorization', `Bearer ${farmer1.customerToken}`)
      .send({
        customerId: farmer1.customerId,
        requestedAmount: 2000,
        reason: 'Cattle feed & fodder purchase',
        recoveryType: 'MONTHLY_BILL_DEDUCTION',
        idempotencyKey: 'adv-req-f1-001',
      });
    assert.equal(reqRes.status, 201, JSON.stringify(reqRes.body));
    const advanceId = reqRes.body.data.id;
    assert.equal(reqRes.body.data.status, 'PENDING_APPROVAL');

    // Cross-farmer blocked from inspecting farmer1's advance
    const crossFarmer = await api
      .get(`/api/v1/ledger/advances/${advanceId}`)
      .set('Authorization', `Bearer ${farmer2.customerToken}`);
    assert.equal(crossFarmer.status, 403);

    // Operator requests a second advance and tries to self-approve -> blocked by permission or maker-checker
    const reqBySup = await api
      .post('/api/v1/ledger/advances/request')
      .set('Authorization', `Bearer ${supervisor.token}`)
      .send({
        customerId: farmer1.customerId,
        requestedAmount: 500,
        reason: 'Emergency vet support',
        recoveryType: 'MANUAL',
        idempotencyKey: 'adv-req-sup-self',
      });
    assert.equal(reqBySup.status, 201);
    const selfApprove = await api
      .post(`/api/v1/ledger/advances/${reqBySup.body.data.id}/approve`)
      .set('Authorization', `Bearer ${supervisor.token}`)
      .send({ approvedAmount: 500 });
    assert.equal(selfApprove.status, 403);

    // Admin rejects the second request
    const rejectRes = await api
      .post(`/api/v1/ledger/advances/${reqBySup.body.data.id}/reject`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ rejectionReason: 'Combine with primary advance' });
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.body.data.status, 'REJECTED');

    // Supervisor approves farmer1's advance, then Accountant disburses it
    const appRes = await api
      .post(`/api/v1/ledger/advances/${advanceId}/approve`)
      .set('Authorization', `Bearer ${supervisor.token}`)
      .send({ approvedAmount: 2000 });
    assert.equal(appRes.status, 200);
    assert.equal(appRes.body.data.status, 'APPROVED');

    const disbRes = await api
      .post(`/api/v1/ledger/advances/${advanceId}/disburse`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ disbursementChannel: 'CASH', idempotencyKey: 'adv-disb-001' });
    assert.equal(disbRes.status, 200, JSON.stringify(disbRes.body));
    assert.equal(disbRes.body.data.status, 'ACTIVE');
    assert.equal(disbRes.body.data.outstandingAmount, 2000);
    // Farmer1 ledger was 5000, now 5000 - 2000 = 3000
    assert.equal(disbRes.body.data.currentLedgerBalance, 3000);

    // Over-recovery (> 2000) blocked
    const overRec = await api
      .post(`/api/v1/ledger/advances/${advanceId}/recover`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ amount: 2500, recoveryMode: 'MANUAL_CASH', idempotencyKey: 'rec-over-1' });
    assert.equal(overRec.status, 409);

    // Partial recovery Rs 800 cash -> outstanding becomes 1200, ledger goes back up to 3800!
    const partRec = await api
      .post(`/api/v1/ledger/advances/${advanceId}/recover`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ amount: 800, recoveryMode: 'MANUAL_CASH', idempotencyKey: 'rec-part-1' });
    assert.equal(partRec.status, 200, JSON.stringify(partRec.body));
    assert.equal(partRec.body.data.outstandingAmount, 1200);
    assert.equal(partRec.body.data.status, 'ACTIVE');

    // Idempotent replay does NOT double recover
    const replayRec = await api
      .post(`/api/v1/ledger/advances/${advanceId}/recover`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ amount: 800, recoveryMode: 'MANUAL_CASH', idempotencyKey: 'rec-part-1' });
    assert.equal(replayRec.status, 200);
    assert.equal(replayRec.body.isIdempotentReplay, true);
    assert.equal(replayRec.body.data.outstandingAmount, 1200);

    // Farmer1 can see own advances
    const farmerList = await api
      .get('/api/v1/ledger/advances')
      .set('Authorization', `Bearer ${farmer1.customerToken}`);
    assert.equal(farmerList.status, 200);
    assert.ok(farmerList.body.data.some((a) => a.id === advanceId && a.outstandingAmount === 1200));

    // Staff Outstanding Advances Report
    const advReport = await api
      .get('/api/v1/ledger/advances/report')
      .set('Authorization', `Bearer ${accountant.token}`);
    assert.equal(advReport.status, 200);
    assert.equal(advReport.body.data.summary.totalActiveOutstanding, 1200);
  });

  it('2.5 Retail Milk Sales + Returns & Bulk Plant Dispatch + Acceptance + Settlement + P&L Integration', async () => {
    // Configure sales rate for COW milk
    const rateRes = await api
      .post('/api/v1/sales/rates')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ milkCategory: 'COW', ratePerLiter: 60.0, pricingMode: 'FLAT_PER_LITER' });
    assert.ok([200, 201].includes(rateRes.status), JSON.stringify(rateRes.body));

    // 1. Cash retail sale of 10 L @ 60 = 600
    const cashSale = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        idempotencyKey: 'retail-cash-001',
        milkCategory: 'COW',
        quantityLiters: 10,
        buyerName: 'Ganesh Tea Stall',
        paymentMode: 'CASH',
        businessDate: '2026-12-06',
      });
    assert.equal(cashSale.status, 201, JSON.stringify(cashSale.body));
    assert.equal(cashSale.body.data.grossAmount, 600);
    assert.equal(cashSale.body.data.paymentStatus, 'PAID');
    assert.equal(cashSale.body.data.ledgerTransactionId, null); // Never debits customer credit for CASH sale

    // 2. Credit retail sale to farmer2 of 5 L @ 60 = 300
    const creditSale = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        idempotencyKey: 'retail-credit-001',
        milkCategory: 'COW',
        customerId: farmer2.customerId,
        quantityLiters: 5,
        paymentMode: 'CREDIT_LEDGER',
        businessDate: '2026-12-06',
      });
    assert.equal(creditSale.status, 201, JSON.stringify(creditSale.body));
    assert.equal(creditSale.body.data.paymentStatus, 'CREDIT_DUE');
    assert.ok(creditSale.body.data.ledgerTransactionId);
    assert.equal(creditSale.body.data.cashLedgerEntryId, null);

    // Partial return of 2 L from cashSale -> net becomes 8 L = 480
    const retRes = await api
      .post(`/api/v1/sales/retail/${cashSale.body.data.id}/return`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({
        returnQuantityLiters: 2,
        reason: 'Spillage near gate',
        refundMode: 'CASH',
        idempotencyKey: 'retail-ret-001',
      });
    assert.equal(retRes.status, 200, JSON.stringify(retRes.body));
    assert.equal(retRes.body.data.returnedQuantityLiters, 2);
    assert.equal(retRes.body.data.netAmount, 480);

    // 3. Bulk Buyer + Bulk Dispatch + Acceptance + Settlement
    const buyerRes = await api
      .post('/api/v1/sales/bulk-buyers')
      .set('Authorization', `Bearer ${supervisor.token}`)
      .send({
        name: 'Kolhapur Mahanand Chilling Plant',
        buyerType: 'MILK_PLANT',
        defaultCowRate: 52.0,
      });
    assert.equal(buyerRes.status, 201, JSON.stringify(buyerRes.body));
    const buyerId = buyerRes.body.data.id;

    const dispRes = await api
      .post('/api/v1/sales/bulk-dispatch')
      .set('Authorization', `Bearer ${supervisor.token}`)
      .send({
        idempotencyKey: 'bulk-disp-001',
        buyerId,
        dispatchDate: '2026-12-05',
        milkCategory: 'COW',
        dispatchedQuantityLiters: 100,
        fatPercentage: 4.4,
        snfPercentage: 8.5,
        ratePerLiter: 52.0,
        tankerNumber: 'MH-09-TR-4421',
        driverName: 'Santosh',
      });
    assert.equal(dispRes.status, 201, JSON.stringify(dispRes.body));
    const dispatchId = dispRes.body.data.id;
    assert.equal(dispRes.body.data.sourceProcurementLiters, 100); // Reconciled against Dec 5 procurement!

    // Plant accepts 95 L, rejects 3 L (2 L shortage), deduction Rs 100 => acceptedValue = 4940, net = 4840
    const acceptRes = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/receive`)
      .set('Authorization', `Bearer ${supervisor.token}`)
      .send({
        acceptedQuantityLiters: 95,
        rejectedQuantityLiters: 3,
        deductionAdjustmentAmount: 100,
        rejectionNotes: 'Minor acidity deduction',
      });
    assert.equal(acceptRes.status, 200, JSON.stringify(acceptRes.body));
    assert.equal(acceptRes.body.data.status, 'PARTIALLY_ACCEPTED');
    assert.equal(acceptRes.body.data.shortageLiters, 2);
    assert.equal(acceptRes.body.data.netReceivableAmount, 4840);

    // Over-settlement blocked
    const overSettle = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/settle`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({
        amount: 5000,
        paymentChannel: 'BANK_TRANSFER',
        paymentReference: 'NEFT-999',
        idempotencyKey: 'settle-over',
      });
    assert.equal(overSettle.status, 409);

    // Exact settlement Rs 4840
    const settleRes = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/settle`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({
        amount: 4840,
        paymentChannel: 'BANK_TRANSFER',
        paymentReference: 'NEFT-PLANT-101',
        idempotencyKey: 'settle-full-1',
      });
    assert.equal(settleRes.status, 200, JSON.stringify(settleRes.body));
    assert.equal(settleRes.body.data.paymentStatus, 'SETTLED');
    assert.equal(settleRes.body.data.status, 'SETTLED');
  });

  it('2.8 Annual Bonus Scheme: creation, quality/volume preview, maker-checker approve, post to ledger, farmer statement & reversal', async () => {
    const createRes = await api
      .post('/api/v1/bonus/schemes')
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({
        name: 'FY 2026-27 Diwali Quality Bonus',
        financialYear: '2026-27',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        milkCategoryFilter: 'ALL',
        calculationModel: 'HYBRID',
        fixedAmountPerFarmer: 250,
        ratePerLiter: 2.0,
        minAvgFat: 4.0,
        qualityBonusPerLiter: 1.0,
        minCollectionLiters: 50, // Excludes farmer2 (40 L)!
        minActiveDays: 1,
      });
    assert.equal(createRes.status, 201, JSON.stringify(createRes.body));
    const schemeId = createRes.body.data.scheme.id;
    // Farmer1 has 100 L -> 250 + 200 + 100 = 550; Farmer2 (40 L < 50) -> ineligible
    assert.equal(createRes.body.data.scheme.eligibleFarmersCount, 1);
    assert.equal(createRes.body.data.scheme.totalEstimatedPayout, 550);

    // Submit by Accountant
    const subRes = await api
      .post(`/api/v1/bonus/schemes/${schemeId}/submit`)
      .set('Authorization', `Bearer ${accountant.token}`);
    assert.equal(subRes.status, 200);

    // Accountant cannot self-approve because Admin exists
    const selfApp = await api
      .post(`/api/v1/bonus/schemes/${schemeId}/approve`)
      .set('Authorization', `Bearer ${accountant.token}`);
    assert.equal(selfApp.status, 403);

    // Owner/Admin approves -> Accountant posts to ledger
    const appRes = await api
      .post(`/api/v1/bonus/schemes/${schemeId}/approve`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(appRes.status, 200);

    const postRes = await api
      .post(`/api/v1/bonus/schemes/${schemeId}/post`)
      .set('Authorization', `Bearer ${accountant.token}`);
    assert.equal(postRes.status, 200, JSON.stringify(postRes.body));
    assert.equal(postRes.body.data.scheme.status, 'POSTED');
    assert.equal(postRes.body.data.scheme.totalPostedAmount, 550);

    // Farmer1 sees bonus statement
    const myBonus = await api
      .get('/api/v1/bonus/my')
      .set('Authorization', `Bearer ${farmer1.customerToken}`);
    assert.equal(myBonus.status, 200);
    assert.ok(myBonus.body.data.some((b) => b.schemeId === schemeId && b.finalBonusAmount === 550 && b.payoutStatus === 'POSTED'));

    // Reversal test on a second fixed bonus scheme (created by accountant -> approved by admin -> reversed cleanly!)
    const revCreate = await api
      .post('/api/v1/bonus/schemes')
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({
        name: 'Test Reversible Bonus',
        financialYear: '2026-27',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        milkCategoryFilter: 'ALL',
        calculationModel: 'FIXED_AMOUNT',
        fixedAmountPerFarmer: 100,
        minCollectionLiters: 10,
      });
    assert.equal(revCreate.status, 201, JSON.stringify(revCreate.body));
    const revSchemeId = revCreate.body.data.scheme.id;
    const revRev = await api.post(`/api/v1/bonus/schemes/${revSchemeId}/review`).set('Authorization', `Bearer ${accountant.token}`);
    assert.equal(revRev.status, 200, JSON.stringify(revRev.body));
    const revApp = await api.post(`/api/v1/bonus/schemes/${revSchemeId}/approve`).set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(revApp.status, 200, JSON.stringify(revApp.body));
    const revPost = await api.post(`/api/v1/bonus/schemes/${revSchemeId}/post`).set('Authorization', `Bearer ${accountant.token}`);
    assert.equal(revPost.status, 200, JSON.stringify(revPost.body));
    const revRes = await api
      .post(`/api/v1/bonus/schemes/${revSchemeId}/reverse`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ reason: 'Entered incorrect test fixed slab' });
    assert.equal(revRes.status, 200, JSON.stringify(revRes.body));
    assert.equal(revRes.body.data.scheme.status, 'REVERSED');
  });

  it('2.3 Billing PDF, Advance Recovery in Bill, Bill Cancellation & Reports / Cash Book Reconciliation', async () => {
    // Generate bill for farmer1 across Dec 2026 -> recovers remaining Rs 1200 active advance, includes Rs 550 bonus + Rs 5000 milk
    const genRes = await api
      .post('/api/v1/bills/generate')
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({
        customerId: farmer1.customerId,
        periodStart: '2026-12-01',
        periodEnd: REPORT_TO_DATE,
        cycleType: 'CALENDAR_MONTH',
        cycleName: 'Dec 2026 Monthly Bill',
        applyAdvanceRecovery: true,
      });
    assert.equal(genRes.status, 201, JSON.stringify(genRes.body));
    const billId = genRes.body.data.id;
    assert.equal(genRes.body.data.grossMilkAmount, 5000);

    // Advance was automatically marked FULLY_RECOVERED (1200 recovered, 0 remaining)
    const advAfter = await api
      .get('/api/v1/ledger/advances')
      .set('Authorization', `Bearer ${farmer1.customerToken}`);
    assert.equal(advAfter.status, 200);
    const recoveredAdv = advAfter.body.data.find((a) => a.status === 'FULLY_RECOVERED');
    assert.ok(recoveredAdv, `Expected a FULLY_RECOVERED advance in ${JSON.stringify(advAfter.body.data)}`);
    assert.equal(recoveredAdv.outstandingAmount, 0);

    // Download genuine PDF bytes (%PDF- header)
    const pdfRes = await api
      .get(`/api/v1/bills/${billId}/pdf`)
      .set('Authorization', `Bearer ${farmer1.customerToken}`);
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers['content-type'], 'application/pdf');
    assert.ok(Buffer.isBuffer(pdfRes.body) ? pdfRes.body.toString('latin1').startsWith('%PDF-') : String(pdfRes.text).startsWith('%PDF-'));

    // Cancel unpaid bill non-destructively -> allows regenerating corrected bill cleanly
    const cancelRes = await api
      .post(`/api/v1/bills/${billId}/cancel`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ reason: 'Regenerate after period review' });
    assert.equal(cancelRes.status, 200, JSON.stringify(cancelRes.body));
    assert.equal(cancelRes.body.data.bill_status, 'CANCELLED');

    // Reports Hub & Cash Book endpoints
    const pnlRes = await api
      .get(`/api/v1/reports/profit-loss?fromDate=2026-12-01&toDate=${REPORT_TO_DATE}`)
      .set('Authorization', `Bearer ${accountant.token}`);
    assert.equal(pnlRes.status, 200, JSON.stringify(pnlRes.body));
    // Retail: 480 (net cash) + 300 (credit) = 780; Bulk: 4840; Total milk/dispatch revenue = 5620!
    assert.equal(pnlRes.body.data.revenue.retailMilkSalesRevenue, 780);
    assert.equal(pnlRes.body.data.revenue.bulkDispatchRevenue, 4840);
    assert.equal(pnlRes.body.data.directCosts.annualBonusExpense, 550);

    const cashRes = await api
      .get(`/api/v1/reports/cash-bank-book?fromDate=2026-12-01&toDate=${REPORT_TO_DATE}`)
      .set('Authorization', `Bearer ${accountant.token}`);
    assert.equal(cashRes.status, 200, JSON.stringify(cashRes.body));
    // Bank In = 4840 (bulk settlement); Cash In = 600 (retail cash) + 800 (adv recovery) = 1400; Cash Out = 2000 (adv disb) + 120 (retail return) = 2120
    assert.equal(cashRes.body.data.summary.totalBankIn, 4840);
    assert.equal(cashRes.body.data.summary.totalCashIn, 1400);
    assert.equal(cashRes.body.data.summary.totalCashOut, 2120);

    const salesRep = await api
      .get(`/api/v1/reports/milk-sales?fromDate=2026-12-01&toDate=${REPORT_TO_DATE}`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(salesRep.status, 200);
    assert.equal(salesRep.body.data.summary.retailNetRevenue, 780);
    assert.equal(salesRep.body.data.summary.bulkNetReceivable, 4840);

    const outRep = await api
      .get('/api/v1/reports/farmer-outstanding')
      .set('Authorization', `Bearer ${accountant.token}`);
    assert.equal(outRep.status, 200);
    assert.equal(outRep.body.data.summary.farmersCount, 2);

    const staffRep = await api.get('/api/v1/reports/staff-activity').set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(staffRep.status, 200);

    const devRep = await api.get('/api/v1/reports/device-health').set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(devRep.status, 200);
  });

  it('Phase 4 & Phase 6: Dairy Helpdesk Tickets, Internal Notes Privacy, SLA/FAQ & Cross-Role / Cross-Dairy Security', async () => {
    // Farmer raises support ticket
    const tktRes = await api
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${farmer1.customerToken}`)
      .send({
        category: 'BILLING_PAYMENTS',
        priority: 'HIGH',
        subject: 'Question about bonus weighting',
        description: 'Please confirm cow fat benchmark for Dec cycle',
        attachmentNames: ['receipt-photo.jpg'],
      });
    assert.equal(tktRes.status, 201, JSON.stringify(tktRes.body));
    const ticketId = tktRes.body.data.id;

    // Staff adds internal note (must stay hidden from farmer) and escalates
    await api
      .post(`/api/v1/support/tickets/${ticketId}/comments`)
      .set('Authorization', `Bearer ${supervisor.token}`)
      .send({ message: 'Internal check: verified fat average 4.5%', isInternalNote: true });
    await api
      .post(`/api/v1/support/tickets/${ticketId}/comments`)
      .set('Authorization', `Bearer ${supervisor.token}`)
      .send({ message: 'Your cow average FAT 4.5% qualifies cleanly.', isInternalNote: false });
    await api
      .patch(`/api/v1/support/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${supervisor.token}`)
      .send({ status: 'RESOLVED' });

    const farmerTktDetail = await api
      .get(`/api/v1/support/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${farmer1.customerToken}`);
    assert.equal(farmerTktDetail.status, 200);
    assert.equal(farmerTktDetail.body.data.ticket.status, 'RESOLVED');
    assert.equal(farmerTktDetail.body.data.comments.length, 1); // Only public reply visible!

    // Farmer2 blocked from reading Farmer1's ticket
    const f2Blocked = await api
      .get(`/api/v1/support/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${farmer2.customerToken}`);
    assert.equal(f2Blocked.status, 403);

    // KB/FAQ + Analytics
    const kbRes = await api.get('/api/v1/support/kb').set('Authorization', `Bearer ${farmer1.customerToken}`);
    assert.equal(kbRes.status, 200);
    assert.ok(kbRes.body.data.length >= 3);

    const analyticsRes = await api.get('/api/v1/support/analytics').set('Authorization', `Bearer ${supervisor.token}`);
    assert.equal(analyticsRes.status, 200);
    assert.equal(analyticsRes.body.data.resolvedCount, 1);

    // Role Isolation: Storekeeper cannot manage billing/bonus/rate approvals, Farmer cannot hit staff analytics or advance reports
    const storeBlocked = await api
      .post('/api/v1/bonus/schemes')
      .set('Authorization', `Bearer ${storekeeper.token}`)
      .send({ name: 'Hack Bonus', financialYear: '2026-27', startDate: '2026-12-01', endDate: '2026-12-31', calculationModel: 'FIXED_AMOUNT', fixedAmountPerFarmer: 999 });
    assert.equal(storeBlocked.status, 403);

    const farmerStaffBlocked = await api
      .get('/api/v1/reports/farmer-outstanding')
      .set('Authorization', `Bearer ${farmer1.customerToken}`);
    assert.equal(farmerStaffBlocked.status, 403);

    // Cross-Dairy Isolation: otherTenant admin cannot access Sahyadri Unified tickets/advances/dispatches
    const crossDairyHeader = await api
      .get('/api/v1/ledger/advances')
      .set('Authorization', `Bearer ${otherTenant.adminToken}`)
      .set('x-dairy-tenant-id', tenant.orgId);
    assert.equal(crossDairyHeader.status, 403);
  });

  it('Step 1 Auth Regression: INVENTORY_MANAGER & COLLECTION_OPERATOR login via OTP preserves exact role and center assignment', async () => {
    const operatorStaff = await seedStaffUser(tenant, 'COLLECTION_OPERATOR', 'Vikram Kiosk');
    const storeStaff = await seedStaffUser(tenant, 'INVENTORY_MANAGER', 'Mohan Storekeeper');

    for (const staff of [operatorStaff, storeStaff]) {
      const otpReq = await api
        .post('/api/v1/auth/admin/otp/request')
        .send({ mobileNumber: staff.phone });
      assert.equal(otpReq.status, 200, JSON.stringify(otpReq.body));
      assert.ok(otpReq.body.previewOtp, `Expected previewOtp for ${staff.role}`);

      const verifyRes = await api
        .post('/api/v1/auth/admin/otp/verify')
        .send({ mobileNumber: staff.phone, otp: otpReq.body.previewOtp });
      assert.equal(verifyRes.status, 200, JSON.stringify(verifyRes.body));
      assert.equal(verifyRes.body.user.role, staff.role);
      assert.equal(verifyRes.body.user.centerId, tenant.centerAId);

      const meRes = await api
        .get('/api/v1/auth/admin/me')
        .set('Authorization', `Bearer ${verifyRes.body.token}`);
      assert.equal(meRes.status, 200, JSON.stringify(meRes.body));
      assert.equal(meRes.body.user.role, staff.role);
      assert.equal(meRes.body.user.centerId, tenant.centerAId);
    }
  });
});
