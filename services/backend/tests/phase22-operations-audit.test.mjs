import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';

describe('DFarm Phase 22: Operational Modules Audit & Remediation Regression', () => {
  let tenantA;
  let tenantB;
  let farmerA1;
  let centerManagerAToken;
  let centerManagerAId;
  let todayIst;
  let tankAId;
  let tankBId;
  let tankCenterBId;
  let receivedBatchId;
  let buyerAId;
  let dispatchedChallanId;
  let retailSaleWithTankId;

  before(async () => {
    todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    tenantA = await seedIsolatedDairyTenant({ dairyName: 'Phase22 Ops Dairy A' });
    tenantB = await seedIsolatedDairyTenant({ dairyName: 'Phase22 Rival Dairy B' });

    farmerA1 = await seedApprovedFarmer(tenantA, {
      farmerCode: 'P22-001',
      fullName: 'Ganesh Patil',
      milkCategory: 'COW',
    });

    // Create a center-scoped manager strictly assigned to centerA
    centerManagerAId = crypto.randomUUID();
    await tenantA.controlDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, $2, 'cm_p22_a', 'Center A Manager', 'cm_p22@test.local', '+919822000222', 'CENTER_MANAGER', 'CENTER_MANAGER', 'ACTIVE', NOW(), NOW());`,
      [centerManagerAId, tenantA.orgId]
    );
    await tenantA.tenantDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
       VALUES ($1, $2, 'cm_p22_a', 'Center A Manager', 'cm_p22@test.local', '+919822000222', 'CENTER_MANAGER', 'ACTIVE', NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [centerManagerAId, tenantA.orgId]
    );
    await tenantA.controlDb.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
       VALUES ($1, $2, $3, TRUE, NOW())
       ON CONFLICT (user_id, center_id) DO NOTHING;`,
      [crypto.randomUUID(), centerManagerAId, tenantA.centerAId]
    );
    await tenantA.tenantDb.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
       VALUES ($1, $2, $3, TRUE, NOW())
       ON CONFLICT (user_id, center_id) DO NOTHING;`,
      [crypto.randomUUID(), centerManagerAId, tenantA.centerAId]
    );
    centerManagerAToken = tokenService.signToken({
      userId: centerManagerAId,
      organizationId: tenantA.orgId,
      centerId: tenantA.centerAId,
      centerIds: [tenantA.centerAId],
      role: 'CENTER_MANAGER',
      userRole: 'CENTER_MANAGER',
      actorType: 'STAFF',
      fullName: 'Center A Manager',
      phoneNumber: '+919822000222',
      permissions: ['dispatch:read', 'dispatch:manage', 'sales:retail', 'sales:read', 'reports:dairy_read', 'collections:view_session'],
    });

    // Configure retail rate for COW milk
    const rateRes = await api
      .post('/api/v1/sales/rates')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        centerId: tenantA.centerAId,
        milkCategory: 'COW',
        ratePerLiter: 60,
        pricingMode: 'FLAT_PER_LITER',
      });
    assert.equal(rateRes.status, 201, JSON.stringify(rateRes.body));

    // Seed verified morning collection (300 L COW) on todayIst in centerA
    await tenantA.tenantDb.query(
      `INSERT INTO collection_shifts (center_id, shift_type, start_time, end_time, grace_period_minutes, is_active)
       VALUES ($1, 'MORNING', '05:00:00'::time, '21:00:00'::time, 30, TRUE)
       ON CONFLICT (center_id, shift_type) DO NOTHING;`,
      [tenantA.centerAId]
    );
    const shiftRes = await tenantA.tenantDb.query(
      `SELECT id FROM collection_shifts WHERE center_id = $1 AND shift_type = 'MORNING' LIMIT 1;`,
      [tenantA.centerAId]
    );
    const collSessionId = crypto.randomUUID();
    await tenantA.tenantDb.query(
      `INSERT INTO collection_sessions (
         id, center_id, customer_id, business_date, shift_id, shift_type,
         selected_milk_category, identification_method, session_state,
         intake_sequence_uuid, started_at, completed_at, operator_id, device_id
       ) VALUES ($1, $2, $3, $4::date, $5, 'MORNING', 'COW', 'SUPERVISOR_MANUAL', 'COMPLETED', gen_random_uuid(), NOW(), NOW(), $6, 'KIOSK-P22');`,
      [collSessionId, tenantA.centerAId, farmerA1.customerId, todayIst, shiftRes.rows[0].id, tenantA.operatorId]
    );
    const kioskId = crypto.randomUUID();
    await tenantA.tenantDb.query(
      `INSERT INTO kiosk_shift_sessions (
         id, session_code, organization_id, center_id, business_date, shift, status, opening_operator_id, device_identifier
       ) VALUES ($1, 'SES-P22-01', $2, $3, $4::date, 'MORNING', 'CLOSED', $5, 'KIOSK-P22');`,
      [kioskId, tenantA.orgId, tenantA.centerAId, todayIst, tenantA.operatorId]
    );
    const chartId = crypto.randomUUID();
    const versionId = crypto.randomUUID();
    await tenantA.tenantDb.query(
      `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active, created_at)
       VALUES ($1, $2, $3, 'P22 Cow Chart', 'COW', 'GRID', TRUE, NOW());`,
      [chartId, tenantA.orgId, tenantA.centerAId]
    );
    await tenantA.tenantDb.query(
      `INSERT INTO rate_chart_versions (id, rate_chart_id, version_number, effective_from, is_approved, status, approved_by, approved_at, created_at)
       VALUES ($1, $2, 1, '2020-01-01T00:00:00Z', TRUE, 'PUBLISHED', $3, NOW(), NOW());`,
      [versionId, chartId, tenantA.adminId]
    );
    const collId = crypto.randomUUID();
    await tenantA.tenantDb.query(
      `INSERT INTO milk_collections (
         id, organization_id, center_id, session_id, kiosk_shift_session_id, customer_id,
         business_date, shift_type, milk_category, measurement_unit, net_weight,
         fat_percentage, snf_percentage, applied_rate_per_unit,
         total_amount, rate_chart_version_id,
         client_intake_uuid, idempotency_key, transaction_status, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::date, 'MORNING', 'COW', 'LITERS', 300.000, 4.2, 8.5, 42.00, 12600.00, $8, $1, $9, 'COMPLETED', NOW());`,
      [collId, tenantA.orgId, tenantA.centerAId, collSessionId, kioskId, farmerA1.customerId, todayIst, versionId, `COLL-${collId}`]
    );
  });

  it('1. Bulk Buyer CRUD deduplicates retries and enforces tenant isolation', async () => {
    const create1 = await api
      .post('/api/v1/sales/bulk-buyers')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        name: 'Sahyadri Mega Plant',
        buyerType: 'MILK_PLANT',
        phoneNumber: '9822112233',
        defaultCowRate: 52,
      });
    assert.equal(create1.status, 201, JSON.stringify(create1.body));
    buyerAId = create1.body.data.id;

    // Duplicate retry with same name + type + phone blocked with 409 DUPLICATE_BULK_BUYER
    const dup = await api
      .post('/api/v1/sales/bulk-buyers')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        name: 'sahyadri mega plant',
        buyerType: 'MILK_PLANT',
        phoneNumber: '9822112233',
        defaultCowRate: 52,
      });
    assert.equal(dup.status, 409, JSON.stringify(dup.body));
    assert.equal(dup.body.error.code, 'DUPLICATE_BULK_BUYER');

    // Rival tenant B cannot read Tenant A's buyer
    const rivalRead = await api
      .get(`/api/v1/sales/bulk-buyers/${buyerAId}`)
      .set('Authorization', `Bearer ${tenantB.adminToken}`);
    assert.ok(rivalRead.status === 403 || rivalRead.status === 404);
  });

  it('2. Milk Tanks, Batch Receipt, Double-Allocation Prevention & Center Read Isolation', async () => {
    const tA = await api
      .post('/api/v1/milk-inventory/tanks')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        centerId: tenantA.centerAId,
        tankCode: 'P22-VAT-1',
        tankName: 'Center A Cow VAT 1',
        tankType: 'CHILLER_VAT',
        milkCategory: 'COW',
        measurementUnit: 'LITERS',
        capacityQuantity: 1000,
      });
    assert.equal(tA.status, 201, JSON.stringify(tA.body));
    tankAId = tA.body.data.id;

    const tB = await api
      .post('/api/v1/milk-inventory/tanks')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        centerId: tenantA.centerAId,
        tankCode: 'P22-VAT-2',
        tankName: 'Center A Cow VAT 2',
        tankType: 'CHILLER_VAT',
        milkCategory: 'COW',
        measurementUnit: 'LITERS',
        capacityQuantity: 1000,
      });
    assert.equal(tB.status, 201, JSON.stringify(tB.body));
    tankBId = tB.body.data.id;

    const tCenterB = await api
      .post('/api/v1/milk-inventory/tanks')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        centerId: tenantA.centerBId,
        tankCode: 'P22-CB-1',
        tankName: 'Center B Isolated Tank',
        tankType: 'CHILLER_VAT',
        milkCategory: 'COW',
        measurementUnit: 'LITERS',
        capacityQuantity: 500,
      });
    assert.equal(tCenterB.status, 201, JSON.stringify(tCenterB.body));
    tankCenterBId = tCenterB.body.data.id;

    // Receive verified 300 L morning collection into tankA
    const rcv = await api
      .post(`/api/v1/milk-inventory/tanks/${tankAId}/receive`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p22-rcv-1',
        businessDate: todayIst,
        shiftType: 'MORNING',
        temperatureCelsius: 4.1,
      });
    assert.equal(rcv.status, 201, JSON.stringify(rcv.body));
    receivedBatchId = rcv.body.data.batch.id;
    assert.equal(rcv.body.data.tank.currentQuantity, 300);

    // Double allocation rejected
    const rcvDup = await api
      .post(`/api/v1/milk-inventory/tanks/${tankAId}/receive`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p22-rcv-dup',
        businessDate: todayIst,
        shiftType: 'MORNING',
      });
    assert.equal(rcvDup.status, 409);

    // Center A manager CANNOT pass centerB query param to read Center B tanks/batches/movements/reconciliation
    for (const ep of [
      `/api/v1/milk-inventory/tanks?centerId=${tenantA.centerBId}`,
      `/api/v1/milk-inventory/batches?centerId=${tenantA.centerBId}`,
      `/api/v1/milk-inventory/movements?centerId=${tenantA.centerBId}`,
      `/api/v1/milk-inventory/reconciliation?centerId=${tenantA.centerBId}`,
    ]) {
      const denied = await api.get(ep).set('Authorization', `Bearer ${centerManagerAToken}`);
      assert.equal(denied.status, 403, `Expected 403 for center manager on ${ep}, got ${denied.status}`);
    }

    // Center A manager reading default /tanks only sees Center A tanks (NOT Center B)
    const allowed = await api
      .get('/api/v1/milk-inventory/tanks')
      .set('Authorization', `Bearer ${centerManagerAToken}`);
    assert.equal(allowed.status, 200);
    assert.ok(allowed.body.data.every((t) => t.centerId === tenantA.centerAId));
    assert.ok(!allowed.body.data.some((t) => t.id === tankCenterBId));

    // Transfer 50 L from tankA batch -> tankB and check tank + batch reconciliation
    const trf = await api
      .post('/api/v1/milk-inventory/transfers')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p22-trf-1',
        sourceTankId: tankAId,
        sourceBatchId: receivedBatchId,
        destinationTankId: tankBId,
        quantity: 50,
        reason: 'Balance tanks',
      });
    assert.equal(trf.status, 201, JSON.stringify(trf.body));

    const recon = await api
      .get(`/api/v1/milk-inventory/reconciliation?centerId=${tenantA.centerAId}`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`);
    assert.equal(recon.status, 200);
    assert.equal(recon.body.data.allReconciled, true);
    assert.equal(recon.body.data.allBatchesReconciled, true);
  });

  it('3. Tanker Dispatch enforces tank/bypass guard, prevents duplicate stock deduction & restores stock on cancel', async () => {
    // 3a. Omitting sourceTankId AND stockBypassReason on tank-enabled center -> BLOCKED
    const blockedBypass = await api
      .post('/api/v1/sales/bulk-dispatch')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p22-disp-bypass-block',
        centerId: tenantA.centerAId,
        buyerId: buyerAId,
        dispatchDate: todayIst,
        milkCategory: 'COW',
        dispatchedQuantityLiters: 100,
        ratePerLiter: 52,
      });
    assert.equal(blockedBypass.status, 400, JSON.stringify(blockedBypass.body));
    assert.equal(blockedBypass.body.error.code, 'SOURCE_TANK_REQUIRED');

    // 3b. Explicit stockBypassReason allowed & audited
    const auditedBypass = await api
      .post('/api/v1/sales/bulk-dispatch')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p22-disp-bypass-audit',
        centerId: tenantA.centerAId,
        buyerId: buyerAId,
        dispatchDate: todayIst,
        milkCategory: 'COW',
        dispatchedQuantityLiters: 20,
        ratePerLiter: 52,
        stockBypassReason: 'Direct morning farmer can handover to plant',
      });
    assert.equal(auditedBypass.status, 201, JSON.stringify(auditedBypass.body));
    const bypassAudit = await tenantA.tenantDb.query(
      `SELECT action FROM audit_logs WHERE organization_id = $1 AND entity_id = $2 AND action = 'BULK_DISPATCH_STOCK_BYPASS';`,
      [tenantA.orgId, auditedBypass.body.data.id]
    );
    assert.equal(bypassAudit.rows.length, 1);

    // 3c. Tracked tanker dispatch deducts 100 L from tankA (250 -> 150) & batch
    const disp1 = await api
      .post('/api/v1/sales/bulk-dispatch')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p22-disp-tank-1',
        centerId: tenantA.centerAId,
        buyerId: buyerAId,
        dispatchDate: todayIst,
        milkCategory: 'COW',
        dispatchedQuantityLiters: 100,
        ratePerLiter: 52,
        sourceTankId: tankAId,
        sourceBatchId: receivedBatchId,
      });
    assert.equal(disp1.status, 201, JSON.stringify(disp1.body));
    dispatchedChallanId = disp1.body.data.id;

    // Duplicate retry replays with zero extra deduction
    const dispReplay = await api
      .post('/api/v1/sales/bulk-dispatch')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p22-disp-tank-1',
        centerId: tenantA.centerAId,
        buyerId: buyerAId,
        dispatchDate: todayIst,
        milkCategory: 'COW',
        dispatchedQuantityLiters: 100,
        ratePerLiter: 52,
        sourceTankId: tankAId,
        sourceBatchId: receivedBatchId,
      });
    assert.equal(dispReplay.status, 200);
    assert.equal(dispReplay.body.isIdempotentReplay, true);

    let tanksAfterDisp = await api
      .get(`/api/v1/milk-inventory/tanks?centerId=${tenantA.centerAId}`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`);
    assert.equal(tanksAfterDisp.body.data.find((t) => t.id === tankAId).currentQuantity, 150);

    // 3d. Cancel unsettled dispatch -> RESTORES tankA back to 250 L AND batch stays reconciled!
    const cancelRes = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchedChallanId}/cancel`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({ reason: 'Tanker valve seal failed prior to departure' });
    assert.equal(cancelRes.status, 200, JSON.stringify(cancelRes.body));
    assert.equal(cancelRes.body.data.status, 'CANCELLED');

    const reconAfterCancel = await api
      .get(`/api/v1/milk-inventory/reconciliation?centerId=${tenantA.centerAId}`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`);
    assert.equal(reconAfterCancel.body.data.tanks.find((t) => t.id === tankAId).currentQuantity, 250);
    assert.equal(reconAfterCancel.body.data.allReconciled, true);
    assert.equal(reconAfterCancel.body.data.allBatchesReconciled, true);
  });

  it('4. Plant acceptance enforces exact milli-liter quantity conservation', async () => {
    const disp2 = await api
      .post('/api/v1/sales/bulk-dispatch')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p22-disp-accept-1',
        centerId: tenantA.centerAId,
        buyerId: buyerAId,
        dispatchDate: todayIst,
        milkCategory: 'COW',
        dispatchedQuantityLiters: 100,
        ratePerLiter: 52,
        sourceTankId: tankAId,
        sourceBatchId: receivedBatchId,
      });
    assert.equal(disp2.status, 201);
    const id2 = disp2.body.data.id;

    // 0.001 L mismatch MUST fail under exact milli-liter check!
    const offBy1ml = await api
      .post(`/api/v1/sales/bulk-dispatch/${id2}/receive`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        acceptedQuantityLiters: 96,
        rejectedQuantityLiters: 2,
        shortageLiters: 1.999,
      });
    assert.equal(offBy1ml.status, 400);

    const exactOk = await api
      .post(`/api/v1/sales/bulk-dispatch/${id2}/receive`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        acceptedQuantityLiters: 96,
        rejectedQuantityLiters: 2,
        shortageLiters: 2,
        deductionAdjustmentAmount: 92,
      });
    assert.equal(exactOk.status, 200, JSON.stringify(exactOk.body));
    assert.equal(exactOk.body.data.status, 'PARTIALLY_ACCEPTED');
    assert.equal(exactOk.body.data.netReceivableAmount, 4900); // 96*52=4992 - 92 = 4900
  });

  it('5. Retail sale enforces tank/bypass guard, restores tank stock on cancel & Dashboard reports honest summaries', async () => {
    const blockedRet = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p22-ret-block-1',
        centerId: tenantA.centerAId,
        buyerName: 'Counter Walkin',
        milkCategory: 'COW',
        quantityLiters: 5,
        paymentMode: 'CASH',
        businessDate: todayIst,
      });
    assert.equal(blockedRet.status, 400);
    assert.equal(blockedRet.body.error.code, 'SOURCE_TANK_REQUIRED');

    const okRet = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p22-ret-tank-1',
        centerId: tenantA.centerAId,
        buyerName: 'Counter Walkin',
        milkCategory: 'COW',
        quantityLiters: 10,
        paymentMode: 'CASH',
        businessDate: todayIst,
        sourceTankId: tankAId,
        sourceBatchId: receivedBatchId,
      });
    assert.equal(okRet.status, 201, JSON.stringify(okRet.body));
    retailSaleWithTankId = okRet.body.data.id;

    // Tank A: 250 - 100 (disp2) - 10 (retail) = 140 L
    let recon = await api
      .get(`/api/v1/milk-inventory/reconciliation?centerId=${tenantA.centerAId}`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`);
    assert.equal(recon.body.data.tanks.find((t) => t.id === tankAId).currentQuantity, 140);

    // Cancel retail sale -> Tank A restored back to 150 L!
    const retCancel = await api
      .post(`/api/v1/sales/retail/${retailSaleWithTankId}/cancel`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({ reason: 'Entered wrong customer quantity', idempotencyKey: 'p22-ret-cancel-1' });
    assert.equal(retCancel.status, 200, JSON.stringify(retCancel.body));

    recon = await api
      .get(`/api/v1/milk-inventory/reconciliation?centerId=${tenantA.centerAId}`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`);
    assert.equal(recon.body.data.tanks.find((t) => t.id === tankAId).currentQuantity, 150);
    assert.equal(recon.body.data.allReconciled, true);
    assert.equal(recon.body.data.allBatchesReconciled, true);

    // Dashboard summary returns all read-only operational blocks with exact Center A figures
    const dash = await api
      .get(`/api/v1/dashboard/summary?centerId=${tenantA.centerAId}&businessDate=${todayIst}`)
      .set('Authorization', `Bearer ${centerManagerAToken}`);
    assert.equal(dash.status, 200, JSON.stringify(dash.body));
    assert.equal(dash.body.data.todayCollection.totalLiters, 300);
    assert.equal(dash.body.data.milkInventory.litersUsable, 200); // 150L (tankA) + 50L (tankB)
    assert.equal(dash.body.data.bulkDispatch.activeBulkBuyersCount, 1);
    assert.equal(dash.body.data.bulkDispatch.dispatchedLiters, 120); // 20L audited bypass + 100L disp2 (cancelled excluded)
    assert.equal(dash.body.data.bulkDispatch.acceptedLiters, 96);
    assert.equal(dash.body.data.bulkDispatch.shortageLiters, 2);
    assert.equal(dash.body.data.retailSales.salesCount, 0); // cancelled retail excluded
    assert.ok(Array.isArray(dash.body.data.unavailableSections));
    assert.equal(dash.body.data.unavailableSections.length, 0, JSON.stringify(dash.body.data.unavailableSections));
  });
});
