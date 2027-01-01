import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { formatDateInTimeZone, DEFAULT_DAIRY_TIMEZONE } from '@dfarm/shared-types';
import { api as http, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';

const TODAY_IST = formatDateInTimeZone(new Date(), DEFAULT_DAIRY_TIMEZONE);
const PNL_TO_DATE = TODAY_IST > '2026-12-31' ? TODAY_IST : '2026-12-31';

async function api(method, path, { token, headers = {}, body } = {}) {
  const m = method.toLowerCase();
  let req = http[m](path);
  if (token) req = req.set('Authorization', `Bearer ${token}`);
  for (const [k, v] of Object.entries(headers)) {
    req = req.set(k, v);
  }
  if (body !== undefined) {
    req = req.send(body);
  }
  return req;
}

async function seedOwner(tenant, fullName = 'Dairy Owner') {
  const userId = crypto.randomUUID();
  const uname = `owner-${userId.slice(0, 8)}`;
  const phone = `+9193${Math.floor(10000000 + Math.random() * 89999999)}`;

  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'DAIRY_OWNER', 'DAIRY_OWNER', 'ACTIVE', NOW(), NOW());`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone]
  );
  await tenant.tenantDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'DAIRY_OWNER', 'ACTIVE', NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone]
  );
  await tenant.controlDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW())
     ON CONFLICT (user_id, center_id) DO NOTHING;`,
    [crypto.randomUUID(), userId, tenant.centerAId]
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
    role: 'DAIRY_OWNER',
    actorType: 'STAFF',
    fullName,
    phoneNumber: phone,
  });

  return { userId, token, phone };
}

describe('D3 — Milk Tank/Batch Inventory, Feed Adjustments & Complete P&L Reconciliation', () => {
  let tenantA;
  let tenantB;
  let ownerA;
  let checkerA;
  let ownerB;
  let farmerA;
  let tankVat1;
  let tankSilo2;
  let tankKg;
  let batch1;
  let receiptMovId;
  let bulkBuyer;

  before(async () => {
    tenantA = await seedIsolatedDairyTenant({ dairyCode: 'D3_INV_A', dairyName: 'D3 Inventory Dairy A' });
    tenantB = await seedIsolatedDairyTenant({ dairyCode: 'D3_INV_B', dairyName: 'D3 Inventory Dairy B' });
    ownerA = await seedOwner(tenantA, 'D3 Owner Alpha');
    checkerA = await seedOwner(tenantA, 'D3 Checker Alpha');
    ownerB = await seedOwner(tenantB, 'D3 Owner Beta');

    farmerA = await seedApprovedFarmer(tenantA, {
      fullName: 'Ramesh Dairy Farmer',
      farmerCode: 'D3F-01',
      mobileNumber: '+919823400001',
    });

    // Seed shift, collection session, kiosk session, rate chart & verified milk_collections in Tenant A
    await tenantA.tenantDb.query(
      `INSERT INTO collection_shifts (center_id, shift_type, start_time, end_time, grace_period_minutes, is_active)
       VALUES ($1, 'MORNING', '05:00:00'::time, '11:00:00'::time, 30, TRUE)
       ON CONFLICT (center_id, shift_type) DO NOTHING;`,
      [tenantA.centerAId]
    );
    const shiftRes = await tenantA.tenantDb.query(
      `SELECT id FROM collection_shifts WHERE center_id = $1 AND shift_type = 'MORNING' LIMIT 1;`,
      [tenantA.centerAId]
    );
    const collSessionId = crypto.randomUUID();
    const collSessionId2 = crypto.randomUUID();
    await tenantA.tenantDb.query(
      `INSERT INTO collection_sessions (
         id, center_id, customer_id, business_date, shift_id, shift_type,
         selected_milk_category, identification_method, session_state,
         intake_sequence_uuid, started_at, completed_at, operator_id, device_id
       ) VALUES
       ($1, $2, $3, '2026-03-10', $4, 'MORNING', 'COW', 'SUPERVISOR_MANUAL', 'COMPLETED', gen_random_uuid(), NOW(), NOW(), $5, 'KIOSK-D3'),
       ($6, $2, $3, '2026-03-10', $4, 'MORNING', 'BUFFALO', 'SUPERVISOR_MANUAL', 'COMPLETED', gen_random_uuid(), NOW(), NOW(), $5, 'KIOSK-D3');`,
      [collSessionId, tenantA.centerAId, farmerA.customerId, shiftRes.rows[0].id, tenantA.operatorId, collSessionId2]
    );
    const kioskId = crypto.randomUUID();
    await tenantA.tenantDb.query(
      `INSERT INTO kiosk_shift_sessions (
         id, session_code, organization_id, center_id, business_date, shift, status, opening_operator_id, device_identifier
       ) VALUES ($1, 'SES-D3-01', $2, $3, '2026-03-10', 'MORNING', 'CLOSED', $4, 'KIOSK-D3');`,
      [kioskId, tenantA.orgId, tenantA.centerAId, tenantA.operatorId]
    );
    const chartId = crypto.randomUUID();
    const versionId = crypto.randomUUID();
    await tenantA.tenantDb.query(
      `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active, created_at)
       VALUES ($1, $2, $3, 'D3 Cow Chart', 'COW', 'GRID', TRUE, NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [chartId, tenantA.orgId, tenantA.centerAId]
    );
    await tenantA.tenantDb.query(
      `INSERT INTO rate_chart_versions (id, rate_chart_id, version_number, effective_from, is_approved, status, approved_by, approved_at, created_at)
       VALUES ($1, $2, 1, '2020-01-01T00:00:00Z', TRUE, 'PUBLISHED', $3, NOW(), NOW());`,
      [versionId, chartId, tenantA.adminId]
    );

    const colId1 = crypto.randomUUID();
    const colId2 = crypto.randomUUID();
    await tenantA.tenantDb.query(
      `INSERT INTO milk_collections (
         id, organization_id, center_id, session_id, kiosk_shift_session_id, customer_id,
         business_date, shift_type, milk_category, net_weight, measurement_unit,
         fat_percentage, snf_percentage, applied_rate_per_unit,
         total_amount, rate_chart_version_id, device_id,
         client_intake_uuid, idempotency_key, transaction_status, created_at
       ) VALUES
       ($1, $2, $3, $4, $5, $6, '2026-03-10', 'MORNING', 'COW', 100.000, 'LITERS', 4.2, 8.5, 42.00, 4200.00, $7, 'KIOSK-D3', $1, 'col-d3-001', 'COMPLETED', NOW()),
       ($8, $2, $3, $9, $5, $6, '2026-03-10', 'MORNING', 'BUFFALO', 20.000, 'KG', 6.8, 9.0, 60.00, 1200.00, $7, 'KIOSK-D3', $8, 'col-d3-002', 'COMPLETED', NOW());`,
      [
        colId1,
        tenantA.orgId,
        tenantA.centerAId,
        collSessionId,
        kioskId,
        farmerA.customerId,
        versionId,
        colId2,
        collSessionId2,
      ]
    );
  });

  it('creates milk tanks, enforces unit consistency, receives collections once, and prevents double allocation', async () => {
    const createVat1 = await api('post', '/api/v1/milk-inventory/tanks', {
      token: ownerA.token,
      body: {
        centerId: tenantA.centerAId,
        tankCode: 'VAT-COW-01',
        tankName: 'Chiller Vat Cow 1',
        tankType: 'CHILLER_VAT',
        milkCategory: 'COW',
        measurementUnit: 'LITERS',
        capacityQuantity: 500,
      },
    });
    assert.equal(createVat1.status, 201);
    tankVat1 = createVat1.body.data;

    const createSilo2 = await api('post', '/api/v1/milk-inventory/tanks', {
      token: ownerA.token,
      body: {
        centerId: tenantA.centerBId,
        tankCode: 'SILO-CENTERB-01',
        tankName: 'Center B Dispatch Silo',
        tankType: 'SILO',
        milkCategory: 'MIXED',
        measurementUnit: 'LITERS',
        capacityQuantity: 1000,
      },
    });
    assert.equal(createSilo2.status, 201);
    tankSilo2 = createSilo2.body.data;

    const createKgTank = await api('post', '/api/v1/milk-inventory/tanks', {
      token: ownerA.token,
      body: {
        centerId: tenantA.centerAId,
        tankCode: 'CAN-KG-01',
        tankName: 'Buffalo KG Storage',
        tankType: 'CAN_STORAGE',
        milkCategory: 'BUFFALO',
        measurementUnit: 'KG',
        capacityQuantity: 200,
      },
    });
    assert.equal(createKgTank.status, 201);
    tankKg = createKgTank.body.data;

    // Receive COW LITERS collection into VAT-COW-01
    const rcvRes = await api('post', `/api/v1/milk-inventory/tanks/${tankVat1.id}/receive`, {
      token: ownerA.token,
      body: {
        idempotencyKey: 'rcv-cow-2026-03-10',
        businessDate: '2026-03-10',
        shiftType: 'MORNING',
        temperatureCelsius: 4.1,
      },
    });
    assert.equal(rcvRes.status, 201);
    assert.equal(rcvRes.body.data.tank.currentQuantity, 100);
    assert.equal(rcvRes.body.data.batch.unitCost, 42);
    batch1 = rcvRes.body.data.batch;
    receiptMovId = rcvRes.body.data.movement.id;

    // Second receive call on same date must reject double allocation (409)
    const dupRcv = await api('post', `/api/v1/milk-inventory/tanks/${tankVat1.id}/receive`, {
      token: ownerA.token,
      body: {
        idempotencyKey: 'rcv-cow-2026-03-10-second',
        businessDate: '2026-03-10',
        shiftType: 'MORNING',
      },
    });
    assert.equal(dupRcv.status, 409);
  });

  it('transfers across centers, blocks unit mismatch / overdraft, handles quality hold, wastage & physical verification', async () => {
    // Reject transferring LITERS vat into KG tank
    const unitMismatch = await api('post', '/api/v1/milk-inventory/transfers', {
      token: ownerA.token,
      body: {
        idempotencyKey: 'trf-bad-unit-1',
        sourceTankId: tankVat1.id,
        destinationTankId: tankKg.id,
        quantity: 10,
      },
    });
    assert.equal(unitMismatch.status, 400);
    assert.equal(unitMismatch.body.error?.code || unitMismatch.body.code, 'UNIT_MISMATCH');

    // Transfer 40 LITERS from Center A Vat 1 -> Center B Silo 2
    const trfRes = await api('post', '/api/v1/milk-inventory/transfers', {
      token: ownerA.token,
      body: {
        idempotencyKey: 'trf-a-to-b-40',
        sourceTankId: tankVat1.id,
        destinationTankId: tankSilo2.id,
        sourceBatchId: batch1.id,
        quantity: 40,
        reason: 'Chilling balance transfer to Center B dispatch silo',
      },
    });
    assert.equal(trfRes.status, 201);

    // Put 10L on QUALITY_HOLD on batch1 (remaining usable on batch1 = 50L out of 60L balance)
    const holdRes = await api('post', '/api/v1/milk-inventory/wastage-quality', {
      token: ownerA.token,
      body: {
        idempotencyKey: 'hold-batch1-10',
        tankId: tankVat1.id,
        batchId: batch1.id,
        actionType: 'QUALITY_HOLD',
        quantity: 10,
        reason: 'Acidity check pending lab clearance',
      },
    });
    assert.equal(holdRes.status, 201);
    assert.equal(holdRes.body.data.tank.availableQuantity, 50);

    // Record 5L WASTAGE_LOSS from batch1 (cost = 5 * 42 = 210)
    const wasteRes = await api('post', '/api/v1/milk-inventory/wastage-quality', {
      token: ownerA.token,
      body: {
        idempotencyKey: 'waste-batch1-5',
        tankId: tankVat1.id,
        batchId: batch1.id,
        actionType: 'WASTAGE_LOSS',
        quantity: 5,
        reason: 'Chiller valve flush & sample testing loss',
      },
    });
    assert.equal(wasteRes.status, 201);
    assert.equal(wasteRes.body.data.tank.currentQuantity, 55);
    assert.equal(wasteRes.body.data.movement.totalCostValue, 210);

    // Release 10L hold so batch1 has full 55L usable
    const relRes = await api('post', '/api/v1/milk-inventory/wastage-quality', {
      token: ownerA.token,
      body: {
        idempotencyKey: 'release-batch1-10',
        tankId: tankVat1.id,
        batchId: batch1.id,
        actionType: 'QUALITY_RELEASE',
        quantity: 10,
        reason: 'Lab test passed acidity spec',
      },
    });
    assert.equal(relRes.status, 201);
    assert.equal(relRes.body.data.tank.availableQuantity, 55);

    // Retail sale of 25L consuming from tankVat1 & batch1
    const saleRes = await api('post', '/api/v1/sales/retail', {
      token: ownerA.token,
      body: {
        idempotencyKey: 'rms-d3-25l',
        centerId: tenantA.centerAId,
        buyerName: 'Local Dairy Counter',
        milkCategory: 'COW',
        quantityLiters: 25,
        ratePerLiter: 56,
        paymentMode: 'CASH',
        businessDate: '2026-03-10',
        sourceTankId: tankVat1.id,
        sourceBatchId: batch1.id,
      },
    });
    assert.equal(saleRes.status, 201);

    // Over-draft attempt (trying to sell 35L when only 30L left in VAT-COW-01) must fail (409)
    const overdraftSale = await api('post', '/api/v1/sales/retail', {
      token: ownerA.token,
      body: {
        idempotencyKey: 'rms-d3-overdraft',
        centerId: tenantA.centerAId,
        buyerName: 'Local Dairy Counter',
        milkCategory: 'COW',
        quantityLiters: 35,
        ratePerLiter: 56,
        paymentMode: 'CASH',
        businessDate: '2026-03-10',
        sourceTankId: tankVat1.id,
        sourceBatchId: batch1.id,
      },
    });
    assert.equal(overdraftSale.status, 409);

    // Create bulk buyer & dispatch 40L from tankSilo2 (Center B), then plant accepts 40L
    const buyerRes = await api('post', '/api/v1/sales/bulk-buyers', {
      token: ownerA.token,
      body: {
        name: 'Sahyadri Mega Plant',
        buyerType: 'MILK_PLANT',
        defaultCowRate: 48,
        defaultMixedRate: 48,
      },
    });
    assert.equal(buyerRes.status, 201);
    bulkBuyer = buyerRes.body.data;

    const dispRes = await api('post', '/api/v1/sales/bulk-dispatch', {
      token: ownerA.token,
      body: {
        idempotencyKey: 'bmd-d3-40l',
        centerId: tenantA.centerBId,
        buyerId: bulkBuyer.id,
        dispatchDate: '2026-03-10',
        milkCategory: 'MIXED',
        dispatchedQuantityLiters: 40,
        ratePerLiter: 48,
        status: 'DISPATCHED',
        sourceTankId: tankSilo2.id,
      },
    });
    assert.equal(dispRes.status, 201);
    const dispatchId = dispRes.body.data.id;

    const accRes = await api('post', `/api/v1/sales/bulk-dispatch/${dispatchId}/receive`, {
      token: ownerA.token,
      body: {
        acceptedQuantityLiters: 40,
        rejectedQuantityLiters: 0,
        shortageLiters: 0,
      },
    });
    assert.equal(accRes.status, 200);

    // Physical verification on VAT-COW-01 (book balance is 30L, physical dipstick shows 29.5L -> -0.5L deficit)
    const verifyRes = await api('post', '/api/v1/milk-inventory/verify', {
      token: ownerA.token,
      body: {
        idempotencyKey: 'ver-vat1-0310',
        tankId: tankVat1.id,
        physicalObservedQuantity: 29.5,
        reason: 'Evening chiller dipstick measurement',
      },
    });
    assert.equal(verifyRes.status, 201);
    assert.equal(verifyRes.body.data.varianceQuantity, -0.5);

    // Reconciliation check must report allReconciled = true
    const reconRes = await api('get', '/api/v1/milk-inventory/reconciliation', {
      token: ownerA.token,
    });
    assert.equal(reconRes.status, 200);
    assert.equal(reconRes.body.data.allReconciled, true);

    // Cannot reverse collection receipt after batch milk has already been dispatched/sold
    const revBlocked = await api('post', `/api/v1/milk-inventory/movements/${receiptMovId}/reverse`, {
      token: ownerA.token,
      body: { reason: 'Should fail after dispatch' },
    });
    assert.equal(revBlocked.status, 409, JSON.stringify(revBlocked.body));

    // Tenant B cannot read Tenant A tanks or reconciliation
    const crossTenant = await api('get', '/api/v1/milk-inventory/tanks', {
      token: ownerB.token,
    });
    assert.equal(crossTenant.status, 200);
    assert.equal(crossTenant.body.data.length, 0);
  });

  it('tracks feed adjustments/wastage with negative-stock guard & reconciles feed + COMPLETE P&L with payroll & opex', async () => {
    // 1. Seed feed category, product, and stock receipt (20 bags @ Rs 1000/bag)
    const catRes = await api('post', '/api/v1/feed/categories', {
      token: ownerA.token,
      body: { name: 'Cattle Feed', description: 'Balanced feed' },
    });
    assert.equal(catRes.status, 201);

    const prodRes = await api('post', '/api/v1/feed/products', {
      token: ownerA.token,
      body: {
        categoryId: catRes.body.data.id,
        code: 'CF-GOLD-50',
        name: 'Gold Pellet Feed 50kg',
        baseUnit: 'BAG',
        purchaseRate: 1000,
        sellingPrice: 1200,
        minimumStockLevel: 5,
      },
    });
    assert.equal(prodRes.status, 201);
    const productId = prodRes.body.data.id;

    const stkRes = await api('post', '/api/v1/feed/stock', {
      token: ownerA.token,
      body: {
        productId,
        centerId: tenantA.centerAId,
        quantity: 20,
        unitCost: 1000,
        idempotencyKey: 'feed-stk-d3-20',
      },
    });
    assert.equal(stkRes.status, 200);

    // Record 2 bags DAMAGED_WRITE_OFF -> cost = Rs 2000
    const wasteRes = await api('post', '/api/v1/feed/adjustments', {
      token: ownerA.token,
      body: {
        productId,
        centerId: tenantA.centerAId,
        adjustmentType: 'DAMAGED_WRITE_OFF',
        quantity: 2,
        reason: 'Moisture damage during monsoon storage',
        idempotencyKey: 'feed-waste-2',
      },
    });
    assert.equal(wasteRes.status, 201);
    assert.equal(wasteRes.body.data.newStock, 18);

    // Over-writeoff (trying to write off 25 bags when 18 exist) blocked (409)
    const negGuard = await api('post', '/api/v1/feed/adjustments', {
      token: ownerA.token,
      body: {
        productId,
        centerId: tenantA.centerAId,
        adjustmentType: 'DAMAGED_WRITE_OFF',
        quantity: 25,
        reason: 'Should fail negative guard',
        idempotencyKey: 'feed-waste-over',
      },
    });
    assert.equal(negGuard.status, 409);

    const feedRecon = await api('get', `/api/v1/feed/reconciliation?centerId=${tenantA.centerAId}`, {
      token: ownerA.token,
    });
    assert.equal(feedRecon.status, 200);
    assert.equal(feedRecon.body.data.allReconciled, true);

    // 2. P&L before expenses or payroll must honestly report PARTIAL
    const partialPnl = await api('get', `/api/v1/reports/profit-loss?fromDate=2026-03-01&toDate=${PNL_TO_DATE}`, {
      token: ownerA.token,
    });
    assert.equal(partialPnl.status, 200);
    assert.equal(partialPnl.body.data.completenessStatus, 'PARTIAL');

    // 3. Post Operating Expense (ELECTRICITY Rs 500) + Create Employee + Finalize Payroll Run (Rs 6000)
    const opexRes = await api('post', '/api/v1/reports/operating-expenses', {
      token: ownerA.token,
      body: {
        expenseDate: '2026-03-10',
        category: 'ELECTRICITY',
        description: 'Chiller compressor power bill',
        amount: 500,
        paymentMode: 'BANK_TRANSFER',
        centerId: tenantA.centerAId,
        idempotencyKey: 'opex-elec-500',
      },
    });
    assert.equal(opexRes.status, 201);

    const empRes = await api('post', '/api/v1/employees', {
      token: ownerA.token,
      body: {
        firstName: 'Kiran',
        lastName: 'Patil',
        mobileNumber: '+919823400099',
        joiningDate: '2026-01-01',
        designation: 'Vat Operator',
        department: 'OPERATIONS',
        primaryCenterId: tenantA.centerAId,
      },
    });
    assert.equal(empRes.status, 201);

    await api('post', `/api/v1/employees/${empRes.body.data.id}/salary-structure`, {
      token: ownerA.token,
      body: {
        calculationBasis: 'DAILY_WAGE',
        baseSalary: 600,
        hra: 0,
        travelAllowance: 0,
        specialAllowance: 0,
        medicalAllowance: 0,
        providentFundEmployee: 0,
        professionalTax: 0,
        tdsTax: 0,
        otherDeductions: 0,
        overtimeHourlyRate: 0,
        effectiveFrom: '2026-01-01',
      },
    });
    for (let d = 10; d <= 19; d++) {
      await api('post', '/api/v1/attendance', {
        token: ownerA.token,
        body: {
          employeeId: empRes.body.data.id,
          centerId: tenantA.centerAId,
          attendanceDate: `2026-03-${d}`,
          shiftType: 'MORNING',
          status: 'PRESENT',
        },
      });
    }
    const runInit = await api('post', '/api/v1/payroll', {
      token: ownerA.token,
      body: { year: 2026, month: 3, centerId: tenantA.centerAId },
    });
    const runId = runInit.body.data.id;
    await api('post', `/api/v1/payroll/${runId}/calculate`, { token: ownerA.token });
    await api('post', `/api/v1/payroll/${runId}/approve`, { token: checkerA.token, body: { action: 'APPROVE' } });
    await api('post', `/api/v1/payroll/${runId}/finalize`, { token: ownerA.token, body: { notes: 'Finalized for P&L' } });

    // 4. Complete P&L Verification
    const completePnl = await api('get', `/api/v1/reports/profit-loss?fromDate=2026-03-01&toDate=${PNL_TO_DATE}`, {
      token: ownerA.token,
    });
    assert.equal(completePnl.status, 200);
    const pnl = completePnl.body.data;
    assert.equal(pnl.completenessStatus, 'COMPLETE');
    // Revenue: Retail (25 * 56 = 1400) + Bulk Accepted (40 * 48 = 1920) = 3320
    assert.equal(pnl.revenue.retailMilkSalesRevenue, 1400);
    assert.equal(pnl.revenue.bulkDispatchRevenue, 1920);
    assert.equal(pnl.revenue.totalOperatingRevenue, 3320);
    // Direct Costs: Procurement (4200 + 1200 = 5400) + Milk Wastage (210) + Feed Wastage (2000) = 7610
    assert.equal(pnl.directCosts.milkProcurementCost, 5400);
    assert.equal(pnl.directCosts.milkWastageCost, 210);
    assert.equal(pnl.directCosts.feedWastageCost, 2000);
    assert.equal(pnl.directCosts.totalDirectCosts, 7610);
    // Operating Expenses: Electricity (500) + Finalized Payroll (10 * 600 = 6000) = 6500
    assert.equal(pnl.operatingExpenses.payrollExpense, 6000);
    assert.equal(pnl.operatingExpenses.totalOperatingExpenses, 6500);
    // Net Result: 3320 - 7610 - 6500 = -10790
    assert.equal(pnl.netProfitLoss, -10790);
  });
});
