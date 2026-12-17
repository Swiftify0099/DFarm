import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  MIGRATION_MANIFEST,
  CONTROL_PLANE_MIGRATIONS,
  TENANT_OPERATIONAL_MIGRATIONS,
} from '@dfarm/database';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';

describe('Phase 6.8 Regression: Pending Farmer Access, Payout LinkedBill 42P08, Cashbook Center Scope & 073 Parity', () => {
  let tenant;
  let pendingFarmer;
  let approvedFarmer;
  let ownerToken;
  let unpinnedAccountantToken;
  let centerAManagerToken;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({ dairyName: 'Phase 6.8 Security Dairy' });
    ownerToken = tenant.adminToken;

    pendingFarmer = await seedApprovedFarmer(tenant, {
      farmerCode: 'PEND-68-1',
      fullName: 'Pending Approval Producer',
      registrationStatus: 'PENDING_APPROVAL',
      status: 'INACTIVE',
    });

    approvedFarmer = await seedApprovedFarmer(tenant, {
      farmerCode: 'APP-68-1',
      fullName: 'Approved Producer',
      registrationStatus: 'APPROVED',
      status: 'ACTIVE',
    });

    const accId = crypto.randomUUID();
    const accName = `acct_68_${crypto.randomBytes(2).toString('hex')}`;
    await tenant.controlDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'Org Accountant', $4, '+919511112222', 'ACCOUNTANT', 'ACCOUNTANT', 'ACTIVE', NOW(), NOW());`,
      [accId, tenant.orgId, accName, `${accName}@test.local`]
    );
    await tenant.tenantDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'Org Accountant', $4, '+919511112222', 'ACCOUNTANT', 'ACCOUNTANT', 'ACTIVE', NOW(), NOW());`,
      [accId, tenant.orgId, accName, `${accName}@test.local`]
    );
    unpinnedAccountantToken = tokenService.signToken({
      userId: accId,
      organizationId: tenant.orgId,
      role: 'ACCOUNTANT',
      actorType: 'STAFF',
      fullName: 'Org Accountant',
    });

    const mgrId = crypto.randomUUID();
    const mgrName = `mgr_68_${crypto.randomBytes(2).toString('hex')}`;
    await tenant.controlDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'Center A Manager', $4, '+919511113333', 'CENTER_MANAGER', 'CENTER_MANAGER', 'ACTIVE', NOW(), NOW());`,
      [mgrId, tenant.orgId, mgrName, `${mgrName}@test.local`]
    );
    await tenant.tenantDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'Center A Manager', $4, '+919511113333', 'CENTER_MANAGER', 'CENTER_MANAGER', 'ACTIVE', NOW(), NOW());`,
      [mgrId, tenant.orgId, mgrName, `${mgrName}@test.local`]
    );
    await tenant.controlDb.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
       VALUES ($1, $2, $3, TRUE, NOW());`,
      [crypto.randomUUID(), mgrId, tenant.centerAId]
    );
    await tenant.tenantDb.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
       VALUES ($1, $2, $3, TRUE, NOW());`,
      [crypto.randomUUID(), mgrId, tenant.centerAId]
    );
    centerAManagerToken = tokenService.signToken({
      userId: mgrId,
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      role: 'CENTER_MANAGER',
      actorType: 'STAFF',
      fullName: 'Center A Manager',
    });
  });

  it('1. Migration catalog includes 073_tenant_users_role_and_mobile_parity.sql as SHARED across Control Plane and Tenant Operational tracks', () => {
    const entry = MIGRATION_MANIFEST.find((m) => m.version === '073');
    assert.ok(entry, 'Migration 073 must exist in MIGRATION_MANIFEST');
    assert.equal(entry.filename, '073_tenant_users_role_and_mobile_parity.sql');
    assert.ok(CONTROL_PLANE_MIGRATIONS.some((m) => m.version === '073'));
    assert.ok(TENANT_OPERATIONAL_MIGRATIONS.some((m) => m.version === '073'));
  });

  it('2. P1 Authorization: PENDING_APPROVAL farmer is blocked (403 CUSTOMER_PENDING_APPROVAL) from active collection/ledger/bills/payments/advances endpoints while still allowed on status check', async () => {
    const statusRes = await api
      .get(`/api/v1/customers/${pendingFarmer.customerId}/status`)
      .set('Authorization', `Bearer ${pendingFarmer.customerToken}`);
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.registrationStatus, 'PENDING_APPROVAL');

    const blockedEndpoints = [
      ['get', '/api/v1/collection/history'],
      ['get', '/api/v1/collections/history'],
      ['get', '/api/v1/ledger/balance'],
      ['get', '/api/v1/ledger/entries'],
      ['get', '/api/v1/bills'],
      ['get', '/api/v1/payments'],
    ];
    for (const [method, endpoint] of blockedEndpoints) {
      const res = await api[method](endpoint).set('Authorization', `Bearer ${pendingFarmer.customerToken}`);
      assert.equal(res.status, 403, `${endpoint} should block PENDING_APPROVAL farmer, got ${res.status}`);
      assert.equal(res.body?.error?.code, 'CUSTOMER_PENDING_APPROVAL');
    }

    const advReq = await api
      .post('/api/v1/ledger/advances/request')
      .set('Authorization', `Bearer ${pendingFarmer.customerToken}`)
      .send({
        customerId: pendingFarmer.customerId,
        requestedAmount: 100,
        reason: 'Pending farmer should be denied',
      });
    assert.equal(advReq.status, 403);
    assert.equal(advReq.body?.error?.code, 'CUSTOMER_PENDING_APPROVAL');

    // Approved farmer still succeeds cleanly
    const okRes = await api
      .get('/api/v1/collection/history')
      .set('Authorization', `Bearer ${approvedFarmer.customerToken}`);
    assert.equal(okRes.status, 200);
  });

  it('3. Payout with linkedBillId and confirmImmediate updates monthly_bills cleanly and replays idempotently without SQL errors', async () => {
    // Credit farmer ledger so payout is eligible
    const creditRes = await api
      .post('/api/v1/ledger/adjustment')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        customerId: approvedFarmer.customerId,
        type: 'CREDIT_ADJUSTMENT',
        amount: 500,
        reason: 'Opening payable credit for bill test',
      });
    assert.equal(creditRes.status, 200, JSON.stringify(creditRes.body));

    const todayIso = new Date().toISOString().slice(0, 10);
    const billGen = await api
      .post('/api/v1/bills/generate')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        customerId: approvedFarmer.customerId,
        periodStart: '2026-12-01',
        periodEnd: todayIso,
        cycleName: 'Cycle 6.8',
        applyAdvanceRecovery: false,
      });
    assert.equal(billGen.status, 201, JSON.stringify(billGen.body));
    const billId = billGen.body.data.id;

    const idemKey = `PAY-68-${crypto.randomUUID().slice(0, 8)}`;
    const pay1 = await api
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        customerId: approvedFarmer.customerId,
        amount: 500,
        paymentMethod: 'CASH',
        referenceNumber: 'VCH-68-1',
        linkedBillId: billId,
        confirmImmediate: true,
        idempotencyKey: idemKey,
      });
    assert.equal(pay1.status, 201, JSON.stringify(pay1.body));
    assert.equal(pay1.body.data.status, 'SETTLED');

    const pay2 = await api
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        customerId: approvedFarmer.customerId,
        amount: 500,
        paymentMethod: 'CASH',
        referenceNumber: 'VCH-68-1',
        linkedBillId: billId,
        confirmImmediate: true,
        idempotencyKey: idemKey,
      });
    assert.equal(pay2.status, 200);
    assert.equal(pay2.body.isIdempotentReplay, true);

    const billDb = await tenant.tenantDb.query(
      `SELECT payment_status, amount_paid, remaining_payable FROM monthly_bills WHERE id = $1`,
      [billId]
    );
    assert.equal(billDb.rows[0].payment_status, 'PAID');
    assert.equal(Number(billDb.rows[0].amount_paid), 500);
    assert.equal(Number(billDb.rows[0].remaining_payable), 0);
  });

  it('4. POST /reports/cash-bank-book enforces active center scope against cross-center spoofing while preserving unpinned Accountant', async () => {
    const crossCenterAttempt = await api
      .post('/api/v1/reports/cash-bank-book')
      .set('Authorization', `Bearer ${centerAManagerToken}`)
      .send({
        direction: 'INFLOW',
        paymentChannel: 'CASH',
        amount: 250,
        description: 'Attempted foreign center post',
        centerId: tenant.centerBId,
      });
    assert.equal(crossCenterAttempt.status, 403);

    const accountantOk = await api
      .post('/api/v1/reports/cash-bank-book')
      .set('Authorization', `Bearer ${unpinnedAccountantToken}`)
      .send({
        direction: 'INFLOW',
        paymentChannel: 'CASH',
        amount: 250,
        description: 'Authorized org-wide accountant cash entry',
      });
    assert.equal(accountantOk.status, 201, JSON.stringify(accountantOk.body));
  });
});
