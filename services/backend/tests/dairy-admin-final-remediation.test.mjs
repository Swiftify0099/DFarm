import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer } from './test-harness.mjs';

const { db } = await import('../dist/infrastructure/database/PostgresPool.js');
const { tenantDbManager } = await import('../dist/infrastructure/database/TenantDatabaseManager.js');
const { buyerOrderService } = await import('../dist/application/services/BuyerOrderService.js');

describe('Dairy Admin Final Remediation Suite (DA-BUG-006/015/026/032, DA-SEC-005/009)', () => {
  let tenant;
  let buyerToken;
  let buyerMembershipId;
  let buyerGlobalId;
  let addressId;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyName: 'Final QA Remediation Dairy',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });

    // Enable delivery policy on Dairy
    const polRes = await api
      .put('/api/v1/dairy-store/delivery-policy')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        deliveryEnabled: true,
        serviceablePinCodes: ['411001'],
        codEnabled: true,
        onlinePaymentEnabled: false,
        subscriptionsEnabled: false,
        deliveryCharge: 20,
        freeDeliveryMinOrder: 500,
        taxRatePercent: 0,
        slots: [
          { code: 'MORNING', label: 'Morning 6-9 AM', startTime: '06:00', endTime: '09:00', isActive: true },
        ],
      });
    assert.equal(polRes.status, 200, JSON.stringify(polRes.body));

    // Verify DA-BUG-011 fields persisted and returned cleanly
    const getPolRes = await api
      .get('/api/v1/dairy-store/delivery-policy')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(getPolRes.status, 200);
    assert.equal(getPolRes.body.data.freeDeliveryMinOrder, 500);
    assert.equal(getPolRes.body.data.slots.length, 1);
    assert.equal(getPolRes.body.data.slots[0].code, 'MORNING');

    // Configure Fresh Milk rate & milk tank stock (available even when hasOwnShop = false!)
    const rateRes = await api
      .post('/api/v1/sales/rates')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ milkCategory: 'COW', ratePerLiter: 60.0, pricingMode: 'FLAT_PER_LITER' });
    assert.ok([200, 201].includes(rateRes.status), JSON.stringify(rateRes.body));
    await tenant.tenantDb.query(
      `INSERT INTO milk_tanks (id, organization_id, center_id, tank_code, tank_name, tank_type, milk_category, measurement_unit, capacity_quantity, current_quantity, held_quantity, is_active)
       VALUES ($1, $2, $3, 'T-COW-QA', 'Cow Tank QA', 'CHILLER_VAT', 'COW', 'LITERS', 500, 120, 0, TRUE);`,
      [crypto.randomUUID(), tenant.orgId, tenant.centerAId]
    );

    // Register Milk Buyer directly via Dairy Admin API
    const buyerPhone = `97${Math.floor(10000000 + Math.random() * 89999999)}`;
    const regBuyer = await api
      .post('/api/v1/customers/buyers')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        fullName: 'QA COD Buyer',
        mobileNumber: buyerPhone,
        dairyId: tenant.orgId,
      });
    assert.ok([200, 201].includes(regBuyer.status), JSON.stringify(regBuyer.body));

    // Login as buyer via OTP preview or direct token
    const otpReq = await api
      .post('/api/v1/auth/unified/otp/request')
      .send({ mobileNumber: buyerPhone });
    assert.equal(otpReq.status, 200, JSON.stringify(otpReq.body));

    // Seed verified buyer session token via test-harness tokenService & central tables
    const { tokenService } = await import('./test-harness.mjs');
    const memRes = await db.query(
      `SELECT id, global_customer_id FROM customer_buyer_memberships WHERE organization_id = $1 LIMIT 1;`,
      [tenant.orgId]
    );
    assert.ok(memRes.rows.length > 0, 'Expected buyer membership row');
    buyerMembershipId = memRes.rows[0].id;
    buyerGlobalId = memRes.rows[0].global_customer_id;

    // Mark buyer phone as OTP-verified in control plane identity (matching prompt5 test fixture)
    await db.query(
      `UPDATE global_customer_identities SET phone_verified_at = NOW() WHERE id = $1;`,
      [buyerGlobalId]
    );

    // Seed buyer delivery address
    const addrRes = await db.query(
      `INSERT INTO buyer_delivery_addresses (
         global_customer_id, buyer_membership_id, organization_id, label, recipient_name,
         house_building, street_area, city, state, pin_code, formatted_address, is_default
       ) VALUES (
         $1, $2, $3, 'HOME', 'QA COD Buyer', '12', 'Milk Lane', 'Pune', 'Maharashtra', '411001', '12 Milk Lane, Pune 411001', TRUE
       ) RETURNING id;`,
      [buyerGlobalId, buyerMembershipId, tenant.orgId]
    );
    addressId = addrRes.rows[0].id;

    buyerToken = tokenService.signToken({
      userId: buyerGlobalId,
      globalCustomerId: buyerGlobalId,
      buyerMembershipId,
      organizationId: tenant.orgId,
      role: 'MILK_BUYER',
      actorType: 'CUSTOMER',
      fullName: 'QA COD Buyer',
      phoneNumber: `+91${buyerPhone}`,
    });
  });

  async function placeCodDairyMilkOrder(qty, idemSuffix) {
    const catRes = await api
      .get('/api/v1/buyer/catalog/home')
      .set('Authorization', `Bearer ${buyerToken}`);
    assert.equal(catRes.status, 200, JSON.stringify(catRes.body));
    const milkList = catRes.body.data?.dairyMilk?.products || catRes.body.data?.dairyMilk || catRes.body.data?.milkItems || [];
    const cowMilk = milkList.find(
      (i) => String(i.milkCategory || i.category || i.name).toUpperCase().includes('COW')
    );
    assert.ok(cowMilk, `Expected COW fresh milk item in catalog: ${JSON.stringify(catRes.body.data).slice(0, 400)}`);

    const items = [{ ownershipType: 'DAIRY_MILK', productId: cowMilk.id, quantity: qty }];
    const quoteRes = await api
      .post('/api/v1/buyer/checkout/quote')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ addressId, items, selectedSlots: { DAIRY: 'MORNING' } });
    assert.equal(quoteRes.status, 200, JSON.stringify(quoteRes.body));

    const chkRes = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        addressId,
        items,
        selectedSlots: { DAIRY: 'MORNING' },
        paymentMethod: 'COD',
        quoteSignature: quoteRes.body.data.quoteSignature,
        idempotencyKey: `cod-qa-${idemSuffix}-${Date.now()}`,
      });
    assert.equal(chkRes.status, 201, JSON.stringify(chkRes.body));
    const dairyOrder = (chkRes.body.data.sellerOrders || chkRes.body.data.orders || []).find((o) => o.sellerType === 'DAIRY');
    assert.ok(dairyOrder, 'Expected DAIRY seller order');
    return dairyOrder;
  }

  it('DA-BUG-006 / DA-SEC-005: PATCH /dairies/:id/config explicitly rejects hasOwnShop mutations with 400', async () => {
    const resCamel = await api
      .patch(`/api/v1/dairies/${tenant.orgId}/config`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ hasOwnShop: true });
    assert.equal(resCamel.status, 400, JSON.stringify(resCamel.body));
    assert.equal(resCamel.body.errorCode, 'HAS_OWN_SHOP_IMMUTABLE');

    const resSnake = await api
      .patch(`/api/v1/dairies/${tenant.orgId}/config`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ has_own_shop: true });
    assert.equal(resSnake.status, 400, JSON.stringify(resSnake.body));
    assert.equal(resSnake.body.errorCode, 'HAS_OWN_SHOP_IMMUTABLE');

    const dbRow = await db.query(`SELECT COALESCE(has_own_shop, FALSE) AS has_own_shop FROM organizations WHERE id = $1;`, [tenant.orgId]);
    assert.equal(dbRow.rows[0].has_own_shop, false);

    // Allowed profile update still returns 200
    const okRes = await api
      .patch(`/api/v1/dairies/${tenant.orgId}/config`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ name: 'Final QA Remediation Dairy Updated' });
    assert.equal(okRes.status, 200, JSON.stringify(okRes.body));
  });

  it('DA-BUG-015: COD confirmation mirrors exactly one inflow to tenant Cash Book, heals outbox retries, and reverses cleanly on cancellation', async () => {
    const ord1 = await placeCodDairyMilkOrder(2, 'ord1'); // 2*60 + 20 delivery = 140
    const expectedTotal1 = Number(ord1.totalAmount);

    const cod1 = await api
      .post(`/api/v1/dairy-store/orders/${ord1.id}/cod-collected`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(cod1.status, 200, JSON.stringify(cod1.body));
    assert.equal(cod1.body.data.paymentStatus, 'COD_COLLECTED');

    // Retry cod-collected -> MUST NOT create duplicate Cash Book entry
    const cod1Retry = await api
      .post(`/api/v1/dairy-store/orders/${ord1.id}/cod-collected`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(cod1Retry.status, 200);

    const cbRows1 = await tenant.tenantDb.query(
      `SELECT * FROM dairy_cash_bank_entries WHERE organization_id = $1 AND reference_entity = 'BUYER_ORDER' AND reference_id = $2;`,
      [tenant.orgId, ord1.id]
    );
    assert.equal(cbRows1.rows.length, 1, 'Expected exactly 1 COD Cash Book inflow row');
    assert.equal(cbRows1.rows[0].entry_type, 'BUYER_ORDER_COD_COLLECTION');
    assert.equal(cbRows1.rows[0].payment_channel, 'CASH');
    assert.equal(cbRows1.rows[0].direction, 'INFLOW');
    assert.equal(Number(cbRows1.rows[0].amount), expectedTotal1);

    const audit1 = await tenant.tenantDb.query(
      `SELECT * FROM audit_logs WHERE organization_id = $1 AND action = 'BUYER_ORDER_COD_MIRRORED' AND entity_id = $2;`,
      [tenant.orgId, ord1.id]
    );
    assert.equal(audit1.rows.length, 1);

    const outbox1 = await db.query(
      `SELECT delivery_status FROM buyer_notification_outbox WHERE dedupe_key = $1;`,
      [`cod-cashbook-sync:${ord1.id}`]
    );
    assert.equal(outbox1.rows[0]?.delivery_status, 'SYNCED');

    // Order 2: confirm COD, then CANCEL -> compensating OUTFLOW must net to 0
    const ord2 = await placeCodDairyMilkOrder(3, 'ord2');
    const cod2 = await api
      .post(`/api/v1/dairy-store/orders/${ord2.id}/cod-collected`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(cod2.status, 200);

    const cancel2 = await api
      .post(`/api/v1/dairy-store/orders/${ord2.id}/status`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ status: 'CANCELLED', reason: 'Buyer cancelled after COD handoff' });
    assert.equal(cancel2.status, 200, JSON.stringify(cancel2.body));

    const cbRows2 = await tenant.tenantDb.query(
      `SELECT direction, entry_type, amount FROM dairy_cash_bank_entries WHERE organization_id = $1 AND reference_entity = 'BUYER_ORDER' AND reference_id = $2 ORDER BY occurred_at ASC;`,
      [tenant.orgId, ord2.id]
    );
    assert.equal(cbRows2.rows.length, 2, 'Expected 1 INFLOW + 1 OUTFLOW reversal row');
    const netOrd2 = cbRows2.rows.reduce(
      (acc, r) => acc + (r.direction === 'INFLOW' ? Number(r.amount) : -Number(r.amount)),
      0
    );
    assert.equal(netOrd2, 0, 'Cancelled COD order must net to ₹0 in Cash Book');

    // Durable outbox replay test: simulate transient tenant DB failure then heal via reconcilePendingCodCashBookMirrors
    const ord3 = await placeCodDairyMilkOrder(1, 'ord3');
    const origGetStrict = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);
    tenantDbManager.getStrictTenantDb = async (id) => {
      if (id === tenant.orgId) throw new Error('Simulated transient tenant DB outage');
      return origGetStrict(id);
    };
    try {
      const cod3 = await api
        .post(`/api/v1/dairy-store/orders/${ord3.id}/cod-collected`)
        .set('Authorization', `Bearer ${tenant.adminToken}`);
      assert.equal(cod3.status, 200);
    } finally {
      tenantDbManager.getStrictTenantDb = origGetStrict;
    }
    const pendingOutbox = await db.query(
      `SELECT delivery_status FROM buyer_notification_outbox WHERE dedupe_key = $1;`,
      [`cod-cashbook-sync:${ord3.id}`]
    );
    assert.equal(pendingOutbox.rows[0]?.delivery_status, 'PENDING');

    const replay = await buyerOrderService.reconcilePendingCodCashBookMirrors();
    assert.ok(replay.synced >= 1);

    const cbRows3 = await tenant.tenantDb.query(
      `SELECT * FROM dairy_cash_bank_entries WHERE organization_id = $1 AND reference_id = $2;`,
      [tenant.orgId, ord3.id]
    );
    assert.equal(cbRows3.rows.length, 1);

    // Cash & Bank Book endpoint reflects ord1 + ord3 (ord2 netted to 0)
    const expectedNetCash = expectedTotal1 + Number(ord3.totalAmount);
    const cbRes = await api
      .get('/api/v1/reports/cash-bank-book')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(cbRes.status, 200, JSON.stringify(cbRes.body));
    assert.equal(cbRes.body.data.summary.netCashBalance, expectedNetCash);
  });

  it('DA-BUG-026: Payroll salary disbursement atomically mirrors one Cash Book outflow and blocks non-finalized/duplicate payouts', async () => {
    const empRes = await api
      .post('/api/v1/employees')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        firstName: 'QA',
        lastName: 'PayrollStaff',
        mobileNumber: `+9194${Math.floor(10000000 + Math.random() * 89999999)}`,
        designation: 'Operator',
        department: 'OPERATIONS',
        primaryCenterId: tenant.centerAId,
        joiningDate: '2026-01-01',
      });
    assert.equal(empRes.status, 201, JSON.stringify(empRes.body));
    const empId = empRes.body.data.id;

    const salRes = await api
      .post(`/api/v1/employees/${empId}/salary-structure`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        calculationBasis: 'MONTHLY',
        baseSalary: 12000,
        effectiveFrom: '2026-01-01',
      });
    assert.equal(salRes.status, 201, JSON.stringify(salRes.body));

    // Create run -> calculate -> approve -> ensure payout BLOCKED before finalize
    const runRes = await api
      .post('/api/v1/payroll')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ centerId: tenant.centerAId, year: 2026, month: 11, notes: 'DA-BUG-026 test' });
    assert.equal(runRes.status, 201, JSON.stringify(runRes.body));
    const runId = runRes.body.data.id;

    const calcRes = await api
      .post(`/api/v1/payroll/${runId}/calculate`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(calcRes.status, 200, JSON.stringify(calcRes.body));

    const slipsRes = await api
      .get(`/api/v1/payroll/${runId}`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(slipsRes.status, 200, JSON.stringify(slipsRes.body));
    const slip = (slipsRes.body.data?.payslips || [])[0];
    assert.ok(slip, `Expected payslip in ${JSON.stringify(slipsRes.body.data).slice(0, 300)}`);

    // Attempt disbursement while UNDER_REVIEW -> MUST fail 409, zero cash book entries
    const earlyPay = await api
      .post('/api/v1/payroll/payments')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        payrollRunId: runId,
        payslipId: slip.id,
        employeeId: empId,
        amount: Math.max(100, Number(slip.netSalary || 1000)),
        paymentMethod: 'BANK_TRANSFER',
      });
    assert.equal(earlyPay.status, 409);

    // Seed second admin for maker-checker approval if required
    const appRes = await api
      .post(`/api/v1/payroll/${runId}/approve`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ action: 'APPROVE', overrideSelfApproveReason: 'Test override' });
    if (appRes.status === 403) {
      // Create distinct checker owner
      const checkerId = crypto.randomUUID();
      const chPhone = `+9193${Math.floor(10000000 + Math.random() * 89999999)}`;
      await tenant.controlDb.query(
        `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
         VALUES ($1, $2, $3, 'Checker Owner', $4, $5, 'DAIRY_OWNER', 'DAIRY_OWNER', 'ACTIVE', NOW(), NOW());`,
        [checkerId, tenant.orgId, `chk-${checkerId.slice(0, 6)}`, `chk-${checkerId.slice(0, 6)}@test.local`, chPhone]
      );
      await tenant.tenantDb.query(
        `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
         VALUES ($1, $2, $3, 'Checker Owner', $4, $5, 'DAIRY_OWNER', 'ACTIVE', NOW(), NOW()) ON CONFLICT (id) DO NOTHING;`,
        [checkerId, tenant.orgId, `chk-${checkerId.slice(0, 6)}`, `chk-${checkerId.slice(0, 6)}@test.local`, chPhone]
      );
      const { tokenService } = await import('./test-harness.mjs');
      const checkerToken = tokenService.signToken({
        userId: checkerId,
        organizationId: tenant.orgId,
        role: 'DAIRY_OWNER',
        actorType: 'STAFF',
        fullName: 'Checker Owner',
        phoneNumber: chPhone,
      });
      const app2 = await api
        .post(`/api/v1/payroll/${runId}/approve`)
        .set('Authorization', `Bearer ${checkerToken}`)
        .send({ action: 'APPROVE' });
      assert.equal(app2.status, 200, JSON.stringify(app2.body));
    } else {
      assert.equal(appRes.status, 200, JSON.stringify(appRes.body));
    }

    const finRes = await api
      .post(`/api/v1/payroll/${runId}/finalize`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ notes: 'Finalized for Cash Book mirror test' });
    assert.equal(finRes.status, 200, JSON.stringify(finRes.body));

    const payAmt = Math.max(100, Number(slip.netSalary || 1000));
    const payRes = await api
      .post('/api/v1/payroll/payments')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        payrollRunId: runId,
        payslipId: slip.id,
        employeeId: empId,
        amount: payAmt,
        paymentMethod: 'BANK_TRANSFER',
        transactionId: 'UTR-SAL-QA-001',
      });
    assert.equal(payRes.status, 201, JSON.stringify(payRes.body));

    // Duplicate disbursement blocked with 409
    const dupPay = await api
      .post('/api/v1/payroll/payments')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        payrollRunId: runId,
        payslipId: slip.id,
        employeeId: empId,
        amount: payAmt,
        paymentMethod: 'BANK_TRANSFER',
      });
    assert.equal(dupPay.status, 409);

    const cbSalaryRows = await tenant.tenantDb.query(
      `SELECT * FROM dairy_cash_bank_entries WHERE organization_id = $1 AND entry_type = 'EMPLOYEE_SALARY_PAYMENT' AND idempotency_key = $2;`,
      [tenant.orgId, `EMP-SALARY-PAY-${slip.id}`]
    );
    assert.equal(cbSalaryRows.rows.length, 1, 'Expected exactly 1 Cash Book outflow row for salary payment');
    assert.equal(cbSalaryRows.rows[0].direction, 'OUTFLOW');
    assert.equal(cbSalaryRows.rows[0].payment_channel, 'BANK_TRANSFER');
    assert.equal(Number(cbSalaryRows.rows[0].amount), payAmt);

    const auditPay = await tenant.tenantDb.query(
      `SELECT * FROM payroll_audit_logs WHERE organization_id = $1 AND entity_type = 'SALARY_PAYMENT' AND entity_id = $2;`,
      [tenant.orgId, payRes.body.data.id]
    );
    assert.equal(auditPay.rows.length, 1);
  });

  it('DA-BUG-032: Duplicate farmer mobile never creates a second DB row (idempotent pending update, rejects approved duplicate)', async () => {
    const mobile = `98${Math.floor(10000000 + Math.random() * 89999999)}`;
    const first = await api
      .post('/api/v1/customers/register')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        organizationId: tenant.orgId,
        centerId: tenant.centerAId,
        fullName: 'QA Unique Farmer',
        mobileNumber: mobile,
        categories: ['COW'],
      });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const firstId = first.body.data.id;

    // Duplicate while PENDING_APPROVAL reuses same customerId (no second row!)
    const pendingDup = await api
      .post('/api/v1/customers/register')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        organizationId: tenant.orgId,
        centerId: tenant.centerAId,
        fullName: 'QA Unique Farmer Retry',
        mobileNumber: mobile,
        categories: ['COW'],
      });
    assert.equal(pendingDup.status, 201);
    assert.equal(pendingDup.body.data.id, firstId, 'Pending retry must reuse exact same farmer ID');

    const countPending = await tenant.tenantDb.query(
      `SELECT COUNT(*)::int AS cnt FROM customers WHERE organization_id = $1 AND normalized_mobile_number LIKE $2;`,
      [tenant.orgId, `%${mobile}`]
    );
    assert.equal(countPending.rows[0].cnt, 1);

    // Approve, then try registering same mobile -> MUST reject!
    await api
      .post(`/api/v1/customers/${firstId}/approve`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ centerId: tenant.centerAId });

    const approvedDup = await api
      .post('/api/v1/customers/register')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        organizationId: tenant.orgId,
        centerId: tenant.centerAId,
        fullName: 'QA Second Farmer Same Mobile',
        mobileNumber: mobile,
        categories: ['BUFFALO'],
      });
    assert.ok(approvedDup.status >= 400 && approvedDup.status < 500, `Expected 4xx, got ${approvedDup.status}`);

    const countApproved = await tenant.tenantDb.query(
      `SELECT COUNT(*)::int AS cnt FROM customers WHERE organization_id = $1 AND normalized_mobile_number LIKE $2;`,
      [tenant.orgId, `%${mobile}`]
    );
    assert.equal(countApproved.rows[0].cnt, 1);

    // Concurrent Promise.all registration with fresh mobile creates strictly 1 row
    const concMobile = `99${Math.floor(10000000 + Math.random() * 89999999)}`;
    const [c1, c2] = await Promise.all([
      api
        .post('/api/v1/customers/register')
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({ organizationId: tenant.orgId, centerId: tenant.centerAId, fullName: 'Conc Farmer A', mobileNumber: concMobile, categories: ['COW'] }),
      api
        .post('/api/v1/customers/register')
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({ organizationId: tenant.orgId, centerId: tenant.centerAId, fullName: 'Conc Farmer B', mobileNumber: concMobile, categories: ['COW'] }),
    ]);
    assert.ok([c1.status, c2.status].some((s) => s === 201));
    const concCount = await tenant.tenantDb.query(
      `SELECT COUNT(*)::int AS cnt FROM customers WHERE organization_id = $1 AND normalized_mobile_number LIKE $2;`,
      [tenant.orgId, `%${concMobile}`]
    );
    assert.equal(concCount.rows[0].cnt, 1, 'Concurrent registration must persist strictly 1 row');
  });

  it('DA-SEC-009: Non-upload JSON routes reject payloads >1MB with 413 while OCR route accepts large payloads', async () => {
    const bigPayload = 'x'.repeat(1_200_000);
    const nonUploadRes = await api
      .post('/api/v1/auth/dairy-admin/otp/request')
      .send({ mobileNumber: '9000000001', pad: bigPayload });
    assert.equal(nonUploadRes.status, 413, `Expected 413 on non-upload route, got ${nonUploadRes.status}`);

    const ocrRes = await api
      .post('/api/v1/rate-charts/ocr-extract')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ fileBase64: bigPayload, mimeType: 'text/plain', milkCategory: 'COW' });
    assert.notEqual(ocrRes.status, 413, 'OCR upload route must allow >1MB JSON payload');
  });
});
