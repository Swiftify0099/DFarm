import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService, withTestClock } from './test-harness.mjs';

const TEST_MORNING_CLOCK = '2026-12-18T08:30:00+05:30';

const { tenantDbManager } = await import(
  '../dist/infrastructure/database/TenantDatabaseManager.js'
);

async function createCenter(tenant, { code, name, status = 'ACTIVE' }) {
  const centerId = crypto.randomUUID();
  const phone = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
  for (const db of [tenant.controlDb, tenant.tenantDb]) {
    await db.query(
      `INSERT INTO dairy_centers (
         id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, '10 Main St', 'Anand', 'Anand', 'Gujarat', '388001', $5, $6, NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [centerId, tenant.orgId, code, name, phone, status]
    );
  }
  return centerId;
}

async function seedStaffActor(
  tenant,
  {
    role,
    dbRole = undefined,
    fullName,
    centerIds = [],
    tokenCenterId = undefined,
    permissions = undefined,
    markPrimary = true,
  }
) {
  const userId = crypto.randomUUID();
  const uname = `${role.toLowerCase().replace(/[^a-z0-9]/g, '')}-${crypto.randomBytes(3).toString('hex')}`;
  const phone = `+9194${Math.floor(10000000 + Math.random() * 89999999)}`;
  const effectiveDbRole = dbRole || role;

  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE', NOW(), NOW());`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone, effectiveDbRole, role]
  );
  await tenant.tenantDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE', NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone, effectiveDbRole, role]
  );

  for (let i = 0; i < centerIds.length; i += 1) {
    const cid = centerIds[i];
    const isPrim = markPrimary && i === 0;
    await tenant.controlDb.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (user_id, center_id) DO NOTHING;`,
      [crypto.randomUUID(), userId, cid, isPrim]
    );
    await tenant.tenantDb.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (user_id, center_id) DO NOTHING;`,
      [crypto.randomUUID(), userId, cid, isPrim]
    );
  }

  const jwtCenterId =
    tokenCenterId !== undefined
      ? tokenCenterId
      : centerIds.length === 1
        ? centerIds[0]
        : undefined;

  const token = tokenService.signToken({
    userId,
    organizationId: tenant.orgId,
    ...(jwtCenterId ? { centerId: jwtCenterId } : {}),
    role,
    actorType: 'STAFF',
    fullName,
    phoneNumber: phone,
    ...(permissions ? { permissions } : {}),
  });

  return { userId, role, fullName, phone, centerIds, token };
}

async function seedCenterProcurement(
  tenant,
  farmer,
  { centerId, operatorId, liters, rate, businessDate, deviceIdentifier }
) {
  const chartId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active, created_at)
     VALUES ($1, $2, $3, 'Report Iso Chart', 'COW', 'GRID', TRUE, NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [chartId, tenant.orgId, centerId]
  );
  await tenant.tenantDb.query(
    `INSERT INTO rate_chart_versions (id, rate_chart_id, version_number, effective_from, is_approved, status, approved_by, approved_at, created_at)
     VALUES ($1, $2, 1, '2020-01-01T00:00:00Z', TRUE, 'PUBLISHED', $3, NOW(), NOW());`,
    [versionId, chartId, tenant.adminId]
  );
  await tenant.tenantDb.query(
    `INSERT INTO rate_chart_cells (id, rate_chart_version_id, fat_percentage, snf_percentage, rate_per_unit)
     VALUES ($1, $2, 4.0, 8.5, $3);`,
    [crypto.randomUUID(), versionId, rate]
  );

  const shiftRes = await tenant.tenantDb.query(
    `INSERT INTO collection_shifts (center_id, shift_type, start_time, end_time, grace_period_minutes, is_active)
     VALUES ($1, 'MORNING', '05:00:00'::time, '21:00:00'::time, 30, TRUE)
     ON CONFLICT (center_id, shift_type) DO UPDATE SET is_active = EXCLUDED.is_active
     RETURNING id;`,
    [centerId]
  );
  const shiftId = shiftRes.rows[0].id;

  const intakeSessionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO collection_sessions (
       id, center_id, customer_id, business_date, shift_id, shift_type,
       selected_milk_category, identification_method, session_state,
       intake_sequence_uuid, started_at, completed_at, operator_id, device_id
     ) VALUES ($1, $2, $3, $4::date, $5, 'MORNING', 'COW', 'SUPERVISOR_MANUAL', 'COMPLETED', gen_random_uuid(), NOW(), NOW(), $6, $7);`,
    [intakeSessionId, centerId, farmer.customerId, businessDate, shiftId, operatorId, deviceIdentifier]
  );

  const kioskSessionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO kiosk_shift_sessions (
       id, session_code, organization_id, center_id, business_date, shift, status,
       opened_at, opening_operator_id, device_identifier, total_liters, cow_liters, transaction_count, total_amount
     ) VALUES ($1, $2, $3, $4, $5::date, 'MORNING', 'CLOSED', NOW(), $6, $7, $8, $8, 1, $9);`,
    [
      kioskSessionId,
      `SH-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      tenant.orgId,
      centerId,
      businessDate,
      operatorId,
      deviceIdentifier,
      liters,
      Number((liters * rate).toFixed(2)),
    ]
  );

  const totalAmount = Number((liters * rate).toFixed(2));
  const collId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO milk_collections (
       id, organization_id, center_id, session_id, kiosk_shift_session_id, customer_id,
       business_date, shift_type, milk_category, net_weight, measurement_unit, pricing_unit,
       fat_percentage, snf_percentage, applied_rate_per_unit,
       total_amount, rate_chart_version_id, device_id,
       client_intake_uuid, idempotency_key, transaction_status, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7::date, 'MORNING', 'COW', $8, 'LITERS', 'PER_LITER', 4.0, 8.5, $9, $10, $11, $12, $1, $13, 'COMPLETED', NOW());`,
    [
      collId,
      tenant.orgId,
      centerId,
      intakeSessionId,
      kioskSessionId,
      farmer.customerId,
      businessDate,
      liters,
      rate,
      totalAmount,
      versionId,
      deviceIdentifier,
      `COLL-${collId}`,
    ]
  );

  await tenant.tenantDb.query(
    `UPDATE customer_ledger_accounts SET current_balance = current_balance + $1, updated_at = NOW() WHERE customer_id = $2;`,
    [totalAmount, farmer.customerId]
  );

  return { collId, totalAmount };
}

describe('Phase 4.7 Security Remediation: Direct Server-Side Center Isolation on All 4 Report Endpoints', () => {
  let dairyA;
  let dairyB;
  let centerCId;
  let inactiveCenterDId;

  let ownerA;
  let unpinnedAdmin;
  let unpinnedAccountant;
  let pinnedDairyAdminA;
  let centerManagerA;
  let centerManagerB;
  let multiCenterMgrAC;
  let reportsOnlyStaffA;
  let revokedCenterMgr;
  let missingCenterMgr;
  let inactivePinnedAdmin;
  let foreignPinnedMgr;
  let ownerRevokedPerms;
  let adminRevokedPerms;
  let superAdminActor;

  let farmerA;
  let farmerB;
  let farmerC;
  let billAExpectedPayable = 0;

  const FOUR_REPORT_ENDPOINTS = [
    '/api/v1/reports/milk-sales',
    '/api/v1/reports/farmer-outstanding',
    '/api/v1/reports/staff-activity',
    '/api/v1/reports/device-health',
  ];

  before(async () => {
    dairyA = await seedIsolatedDairyTenant({
      dairyCode: 'P47A',
      dairyName: 'Phase 4.7 Isolation Dairy A',
      adminRole: 'DAIRY_OWNER',
    });
    dairyB = await seedIsolatedDairyTenant({
      dairyCode: 'P47B',
      dairyName: 'Foreign Tenant Dairy B',
      adminRole: 'DAIRY_OWNER',
    });
    centerCId = await createCenter(dairyA, { code: 'CTR-C', name: 'Center C East', status: 'ACTIVE' });
    inactiveCenterDId = await createCenter(dairyA, { code: 'CTR-D', name: 'Inactive Center D', status: 'INACTIVE' });

    ownerA = { token: dairyA.adminToken, userId: dairyA.adminId };
    unpinnedAdmin = await seedStaffActor(dairyA, {
      role: 'DAIRY_ADMIN',
      fullName: 'Unpinned Dairy Admin',
      centerIds: [],
    });
    unpinnedAccountant = await seedStaffActor(dairyA, {
      role: 'ACCOUNTANT',
      fullName: 'Unpinned Accountant',
      centerIds: [],
    });
    pinnedDairyAdminA = await seedStaffActor(dairyA, {
      role: 'DAIRY_ADMIN',
      fullName: 'Center A Pinned Admin',
      centerIds: [dairyA.centerAId],
    });
    centerManagerA = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Center A Manager',
      centerIds: [dairyA.centerAId],
    });
    centerManagerB = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Center B Manager',
      centerIds: [dairyA.centerBId],
    });
    multiCenterMgrAC = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Multi Center A+C Manager',
      centerIds: [dairyA.centerAId, centerCId],
      markPrimary: false,
    });
    reportsOnlyStaffA = await seedStaffActor(dairyA, {
      role: 'SUPERVISOR',
      fullName: 'Center A Reports Reader',
      centerIds: [dairyA.centerAId],
    });

    revokedCenterMgr = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Revoked Assignment Manager',
      centerIds: [dairyA.centerAId],
      tokenCenterId: dairyA.centerAId,
    });
    await dairyA.controlDb.query(`DELETE FROM user_center_assignments WHERE user_id = $1;`, [revokedCenterMgr.userId]);
    await dairyA.tenantDb.query(`DELETE FROM user_center_assignments WHERE user_id = $1;`, [revokedCenterMgr.userId]);

    missingCenterMgr = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Missing Assignment Manager',
      centerIds: [],
    });

    inactivePinnedAdmin = await seedStaffActor(dairyA, {
      role: 'DAIRY_ADMIN',
      fullName: 'Inactive Center Pinned Admin',
      centerIds: [inactiveCenterDId],
      tokenCenterId: inactiveCenterDId,
    });

    foreignPinnedMgr = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Foreign Org Assignment Manager',
      centerIds: [],
      tokenCenterId: dairyB.centerAId,
    });
    await dairyA.controlDb.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
       VALUES ($1, $2, $3, TRUE, NOW());`,
      [crypto.randomUUID(), foreignPinnedMgr.userId, dairyB.centerAId]
    );

    ownerRevokedPerms = await seedStaffActor(dairyA, {
      role: 'DAIRY_OWNER',
      fullName: 'Revoked Perms Owner',
      centerIds: [],
    });
    for (const permKey of [
      'reports:dairy_read',
      'sales:read',
      'dispatch:read',
      'billing:read',
      'ledger:read',
      'audit:read',
      'devices:read',
      'devices:manage',
    ]) {
      const r = await api
        .post(`/api/v1/staff/${ownerRevokedPerms.userId}/permissions`)
        .set('Authorization', `Bearer ${ownerA.token}`)
        .send({ permissionKey: permKey, grantType: 'REVOKE', reason: 'Phase 4.7 perm revocation test' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }

    adminRevokedPerms = await seedStaffActor(dairyA, {
      role: 'DAIRY_ADMIN',
      fullName: 'Revoked Perms Unpinned Admin',
      centerIds: [],
    });
    for (const permKey of [
      'reports:dairy_read',
      'sales:read',
      'dispatch:read',
      'billing:read',
      'ledger:read',
      'audit:read',
      'dairy:read_staff',
      'dairy:manage_staff',
      'devices:read',
      'devices:manage',
    ]) {
      const r = await api
        .post(`/api/v1/staff/${adminRevokedPerms.userId}/permissions`)
        .set('Authorization', `Bearer ${ownerA.token}`)
        .send({ permissionKey: permKey, grantType: 'REVOKE', reason: 'Phase 4.7 admin perm revocation test' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }

    superAdminActor = await seedStaffActor(dairyA, {
      role: 'SUPER_ADMIN',
      fullName: 'Platform Super Admin',
      centerIds: [],
    });

    farmerA = await seedApprovedFarmer(dairyA, {
      farmerCode: 'P47-A101',
      fullName: 'Farmer Alpha One',
      centerId: dairyA.centerAId,
    });
    farmerB = await seedApprovedFarmer(dairyA, {
      farmerCode: 'P47-B202',
      fullName: 'Farmer Beta Secret',
      centerId: dairyA.centerBId,
    });
    farmerC = await seedApprovedFarmer(dairyA, {
      farmerCode: 'P47-C303',
      fullName: 'Farmer Charlie East',
      centerId: centerCId,
    });

    // Seed milk collections for Dec 5 across Center A, B, and C
    await seedCenterProcurement(dairyA, farmerA, {
      centerId: dairyA.centerAId,
      operatorId: centerManagerA.userId,
      liters: 100,
      rate: 50,
      businessDate: '2026-12-05',
      deviceIdentifier: 'DEV-ALPHA-A',
    });
    await seedCenterProcurement(dairyA, farmerB, {
      centerId: dairyA.centerBId,
      operatorId: centerManagerB.userId,
      liters: 150,
      rate: 60,
      businessDate: '2026-12-05',
      deviceIdentifier: 'DEV-BETA-B',
    });
    await seedCenterProcurement(dairyA, farmerC, {
      centerId: centerCId,
      operatorId: multiCenterMgrAC.userId,
      liters: 40,
      rate: 45,
      businessDate: '2026-12-05',
      deviceIdentifier: 'DEV-CHARLIE-C',
    });

    // Seed dairy sales rates + retail + bulk + RFID for Center A, B, C
    for (const cfg of [
      { centerId: dairyA.centerAId, rate: 55 },
      { centerId: dairyA.centerBId, rate: 62 },
      { centerId: centerCId, rate: 52 },
    ]) {
      const rateRes = await api
        .post('/api/v1/sales/rates')
        .set('Authorization', `Bearer ${ownerA.token}`)
        .send({ centerId: cfg.centerId, milkCategory: 'COW', ratePerLiter: cfg.rate, pricingMode: 'FLAT_PER_LITER' });
      assert.equal(rateRes.status, 201, JSON.stringify(rateRes.body));
    }

    const rfidCardARes = await api
      .post('/api/v1/rfid/dairy-debit')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        cardUid: 'AA:AA:00:01',
        issuedLabel: 'Center A Debit Card',
        holderName: farmerA.fullName,
        assignedCenterId: dairyA.centerAId,
        linkedCustomerId: farmerA.customerId,
        maxDailyLiters: 20,
      });
    assert.equal(rfidCardARes.status, 201, JSON.stringify(rfidCardARes.body));

    const rfidCardBRes = await api
      .post('/api/v1/rfid/dairy-debit')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        cardUid: 'BB:BB:00:02',
        issuedLabel: 'Center B Debit Card',
        holderName: farmerB.fullName,
        assignedCenterId: dairyA.centerBId,
        linkedCustomerId: farmerB.customerId,
        maxDailyLiters: 20,
      });
    assert.equal(rfidCardBRes.status, 201, JSON.stringify(rfidCardBRes.body));

    const opB = await seedStaffActor(dairyA, {
      role: 'COLLECTION_OPERATOR',
      fullName: 'Center B Op',
      centerIds: [dairyA.centerBId],
    });
    const opA = { token: dairyA.operatorToken };

    const [rfidSaleA, rfidSaleB] = await withTestClock(TEST_MORNING_CLOCK, async () => {
      const resA = await api
        .post('/api/v1/sales')
        .set('Authorization', `Bearer ${opA.token}`)
        .send({ idempotencyKey: 'rfid-sale-a-1', centerId: dairyA.centerAId, cardUid: 'AA:AA:00:01', milkCategory: 'COW', quantityLiters: 4 });
      assert.equal(resA.status, 201, JSON.stringify(resA.body));

      const resB = await api
        .post('/api/v1/sales')
        .set('Authorization', `Bearer ${opB.token}`)
        .send({ idempotencyKey: 'rfid-sale-b-1', centerId: dairyA.centerBId, cardUid: 'BB:BB:00:02', milkCategory: 'COW', quantityLiters: 9 });
      assert.equal(resB.status, 201, JSON.stringify(resB.body));
      return [resA, resB];
    });

    // Retail sales in Center A, Center B, Center C
    const retA = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${centerManagerA.token}`)
      .send({
        idempotencyKey: 'ret-a-1',
        centerId: dairyA.centerAId,
        milkCategory: 'COW',
        buyerName: 'Tea Shop Alpha A',
        quantityLiters: 8,
        paymentMode: 'CASH',
        businessDate: '2026-12-06',
      });
    assert.equal(retA.status, 201, JSON.stringify(retA.body)); // 8 * 55 = 440

    const retB = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${centerManagerB.token}`)
      .send({
        idempotencyKey: 'ret-b-1',
        centerId: dairyA.centerBId,
        milkCategory: 'COW',
        buyerName: 'Dairy Parlor Beta B Secret',
        quantityLiters: 14,
        paymentMode: 'CASH',
        businessDate: '2026-12-06',
      });
    assert.equal(retB.status, 201, JSON.stringify(retB.body)); // 14 * 62 = 868

    const retC = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${multiCenterMgrAC.token}`)
      .send({
        idempotencyKey: 'ret-c-1',
        centerId: centerCId,
        milkCategory: 'COW',
        buyerName: 'Booth Charlie C',
        quantityLiters: 5,
        paymentMode: 'CASH',
        businessDate: '2026-12-06',
      });
    assert.equal(retC.status, 201, JSON.stringify(retC.body)); // 5 * 52 = 260

    // Bulk buyers + bulk dispatches in Center A & Center B
    const buyerARes = await api
      .post('/api/v1/sales/bulk-buyers')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ name: 'Plant Alpha A Buyer', buyerType: 'MILK_PLANT', defaultCowRate: 50 });
    assert.equal(buyerARes.status, 201);
    const buyerBRes = await api
      .post('/api/v1/sales/bulk-buyers')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ name: 'Plant Beta B Secret Buyer', buyerType: 'MILK_PLANT', defaultCowRate: 58 });
    assert.equal(buyerBRes.status, 201);

    const dispA = await api
      .post('/api/v1/sales/bulk-dispatch')
      .set('Authorization', `Bearer ${centerManagerA.token}`)
      .send({
        idempotencyKey: 'disp-a-1',
        centerId: dairyA.centerAId,
        buyerId: buyerARes.body.data.id,
        dispatchDate: '2026-12-05',
        milkCategory: 'COW',
        dispatchedQuantityLiters: 40,
        ratePerLiter: 50,
      });
    assert.equal(dispA.status, 201, JSON.stringify(dispA.body));
    const dispARec = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispA.body.data.id}/receive`)
      .set('Authorization', `Bearer ${centerManagerA.token}`)
      .send({ acceptedQuantityLiters: 40, rejectedQuantityLiters: 0 });
    assert.equal(dispARec.status, 200); // 40 * 50 = 2000

    const dispB = await api
      .post('/api/v1/sales/bulk-dispatch')
      .set('Authorization', `Bearer ${centerManagerB.token}`)
      .send({
        idempotencyKey: 'disp-b-1',
        centerId: dairyA.centerBId,
        buyerId: buyerBRes.body.data.id,
        dispatchDate: '2026-12-05',
        milkCategory: 'COW',
        dispatchedQuantityLiters: 90,
        ratePerLiter: 58,
      });
    assert.equal(dispB.status, 201, JSON.stringify(dispB.body));
    const dispBRec = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispB.body.data.id}/receive`)
      .set('Authorization', `Bearer ${centerManagerB.token}`)
      .send({ acceptedQuantityLiters: 90, rejectedQuantityLiters: 0 });
    assert.equal(dispBRec.status, 200); // 90 * 58 = 5220

    // Seed Advances (Center A: 700, Center B: 1900, Center C: 350) + Bills (Center A & Center B)
    for (const adv of [
      { actor: centerManagerA, farmer: farmerA, amt: 700, key: 'adv-a-1' },
      { actor: centerManagerB, farmer: farmerB, amt: 1900, key: 'adv-b-1' },
      { actor: multiCenterMgrAC, farmer: farmerC, amt: 350, key: 'adv-c-1' },
    ]) {
      const rq = await api
        .post('/api/v1/ledger/advances/request')
        .set('Authorization', `Bearer ${adv.farmer.customerToken}`)
        .send({ customerId: adv.farmer.customerId, requestedAmount: adv.amt, reason: 'Feed stock', recoveryType: 'MONTHLY_BILL_DEDUCTION', idempotencyKey: `${adv.key}-req` });
      assert.equal(rq.status, 201, JSON.stringify(rq.body));
      const ap = await api
        .post(`/api/v1/ledger/advances/${rq.body.data.id}/approve`)
        .set('Authorization', `Bearer ${adv.actor.token}`)
        .send({ approvedAmount: adv.amt });
      assert.equal(ap.status, 200, JSON.stringify(ap.body));
      const ds = await api
        .post(`/api/v1/ledger/advances/${rq.body.data.id}/disburse`)
        .set('Authorization', `Bearer ${unpinnedAccountant.token}`)
        .send({ disbursementChannel: 'CASH', idempotencyKey: `${adv.key}-disb` });
      assert.equal(ds.status, 200, JSON.stringify(ds.body));
    }

    for (const f of [farmerA, farmerB]) {
      const bill = await api
        .post('/api/v1/bills/generate')
        .set('Authorization', `Bearer ${unpinnedAccountant.token}`)
        .send({
          customerId: f.customerId,
          periodStart: '2026-12-01',
          periodEnd: '2026-12-31',
          cycleType: 'CALENDAR_MONTH',
          cycleName: `Dec 2026 Bill ${f.farmerCode}`,
          applyAdvanceRecovery: false,
        });
      assert.equal(bill.status, 201, JSON.stringify(bill.body));
      if (f.customerId === farmerA.customerId) {
        billAExpectedPayable = Number(bill.body.data.remainingPayable ?? bill.body.data.netPayableAmount ?? 0);
      }
    }

    // Seed explicit audit logs (Center A, Center B, and center_id IS NULL authored by centerManagerA!)
    await dairyA.tenantDb.query(
      `INSERT INTO audit_logs (id, organization_id, center_id, user_id, action, entity_type, entity_id, created_at)
       VALUES
         ($1, $2, $3, $4, 'CENTER_A_AUDIT_EVENT', 'TEST_ENTITY', $1, NOW()),
         ($5, $2, $6, $7, 'CENTER_B_SECRET_AUDIT_EVENT', 'TEST_ENTITY', $5, NOW()),
         ($8, $2, NULL, $4, 'ORG_NULL_CENTER_AUDIT_SECRET', 'TEST_ENTITY', $8, NOW());`,
      [
        crypto.randomUUID(),
        dairyA.orgId,
        dairyA.centerAId,
        centerManagerA.userId,
        crypto.randomUUID(),
        dairyA.centerBId,
        centerManagerB.userId,
        crypto.randomUUID(),
      ]
    );

    // Seed devices & sync_conflict_records in Center A, B, C
    const devAId = crypto.randomUUID();
    const devBId = crypto.randomUUID();
    const devCId = crypto.randomUUID();
    for (const dv of [
      { id: devAId, cid: dairyA.centerAId, ident: 'DEV-ALPHA-A', reason: 'CONFLICT_ALPHA_A' },
      { id: devBId, cid: dairyA.centerBId, ident: 'DEV-BETA-B-SECRET', reason: 'CONFLICT_BETA_B_SECRET' },
      { id: devCId, cid: centerCId, ident: 'DEV-CHARLIE-C', reason: null },
    ]) {
      await dairyA.tenantDb.query(
        `INSERT INTO devices (id, organization_id, center_id, device_identifier, device_type, device_token_hash, status, is_blocked, last_seen_at, created_at)
         VALUES ($1, $2, $3, $4, 'COUNTER_TERMINAL', $5, 'ACTIVE', FALSE, NOW(), NOW());`,
        [dv.id, dairyA.orgId, dv.cid, dv.ident, crypto.createHash('sha256').update(dv.ident).digest('hex')]
      );
      await dairyA.tenantDb.query(
        `INSERT INTO device_sync_state (id, device_id, last_upstream_sync_at, last_downstream_sync_at, client_app_version)
         VALUES ($1, $2, NOW(), NOW(), '4.7.0');`,
        [crypto.randomUUID(), dv.id]
      );
      if (dv.reason) {
        await dairyA.tenantDb.query(
          `INSERT INTO sync_conflict_records (id, device_id, idempotency_key, entity_type, entity_id, conflict_reason, client_payload, recorded_at)
           VALUES ($1, $2, $3, 'MILK_COLLECTION', $4, $5, '{}'::jsonb, NOW());`,
          [crypto.randomUUID(), dv.id, `conf-${dv.ident}`, crypto.randomUUID(), dv.reason]
        );
      }
    }
  });

  it('1. Center A staff requests Center A reports (unscoped & explicit Center A) and receives STRICTLY Center A payload across all 4 endpoints', async () => {
    for (const actor of [centerManagerA, pinnedDairyAdminA, reportsOnlyStaffA]) {
      for (const suffix of ['', `?centerId=${dairyA.centerAId}`]) {
        // 1) /reports/milk-sales
        const ms = await api
          .get(`/api/v1/reports/milk-sales${suffix}`)
          .set('Authorization', `Bearer ${actor.token}`);
        assert.equal(ms.status, 200, `${actor.fullName} milk-sales failed: ${JSON.stringify(ms.body)}`);
        assert.equal(ms.body.data.summary.rfidDebitCount, 1);
        assert.equal(ms.body.data.summary.rfidDebitLiters, 4);
        assert.equal(ms.body.data.summary.rfidDebitRevenue, 220); // 4 * 55
        assert.equal(ms.body.data.summary.retailCount, 1);
        assert.equal(ms.body.data.summary.retailNetRevenue, 440);
        assert.equal(ms.body.data.summary.bulkDispatchCount, 1);
        assert.equal(ms.body.data.summary.bulkNetReceivable, 2000);
        assert.ok(ms.body.data.retailSales.every((r) => r.centerId === dairyA.centerAId));
        assert.ok(ms.body.data.bulkDispatches.every((d) => d.centerId === dairyA.centerAId));
        assert.doesNotMatch(JSON.stringify(ms.body), /Dairy Parlor Beta B Secret|Plant Beta B Secret Buyer|Booth Charlie C/);

        // 2) /reports/farmer-outstanding
        const fo = await api
          .get(`/api/v1/reports/farmer-outstanding${suffix}`)
          .set('Authorization', `Bearer ${actor.token}`);
        assert.equal(fo.status, 200, `${actor.fullName} farmer-outstanding failed: ${JSON.stringify(fo.body)}`);
        assert.equal(fo.body.data.summary.farmersCount, 1);
        assert.equal(fo.body.data.farmers[0].customerId, farmerA.customerId);
        assert.equal(fo.body.data.summary.totalActiveAdvances, 700);
        assert.ok(billAExpectedPayable > 0);
        assert.equal(fo.body.data.summary.totalUnpaidBills, billAExpectedPayable);
        assert.doesNotMatch(JSON.stringify(fo.body), /Farmer Beta Secret|P47-B202|Farmer Charlie East/);

        // 3) /reports/staff-activity
        const sa = await api
          .get(`/api/v1/reports/staff-activity${suffix}`)
          .set('Authorization', `Bearer ${actor.token}`);
        assert.equal(sa.status, 200, `${actor.fullName} staff-activity failed: ${JSON.stringify(sa.body)}`);
        const logActions = sa.body.data.recentAuditEvents.map((e) => e.action);
        assert.ok(logActions.includes('CENTER_A_AUDIT_EVENT'));
        assert.equal(logActions.includes('CENTER_B_SECRET_AUDIT_EVENT'), false);
        assert.equal(logActions.includes('ORG_NULL_CENTER_AUDIT_SECRET'), false);
        assert.equal(sa.body.data.operatorCollections.length, 1);
        assert.equal(Number(sa.body.data.operatorCollections[0].total_liters), 100);
        assert.doesNotMatch(JSON.stringify(sa.body), /CENTER_B_SECRET|ORG_NULL_CENTER_AUDIT_SECRET/);

        // 4) /reports/device-health
        const dh = await api
          .get(`/api/v1/reports/device-health${suffix}`)
          .set('Authorization', `Bearer ${actor.token}`);
        assert.equal(dh.status, 200, `${actor.fullName} device-health failed: ${JSON.stringify(dh.body)}`);
        assert.equal(dh.body.data.devices.length, 1);
        assert.equal(dh.body.data.devices[0].device_identifier, 'DEV-ALPHA-A');
        assert.equal(dh.body.data.syncConflicts.length, 1);
        assert.equal(dh.body.data.syncConflicts[0].conflict_reason, 'CONFLICT_ALPHA_A');
        assert.doesNotMatch(JSON.stringify(dh.body), /DEV-BETA-B-SECRET|CONFLICT_BETA_B_SECRET|DEV-CHARLIE-C/);
      }
    }

    // CSV format for /milk-sales is also strictly center-scoped
    const csvRes = await api
      .get('/api/v1/reports/milk-sales?format=csv')
      .set('Authorization', `Bearer ${centerManagerA.token}`);
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.text, /Tea Shop Alpha A/);
    assert.match(csvRes.text, /Plant Alpha A Buyer/);
    assert.doesNotMatch(csvRes.text, /Dairy Parlor Beta B Secret|Plant Beta B Secret Buyer/);
  });

  it('2. Center A staff attempting Center B data or organization-wide scope is DENIED (403) across all 4 endpoints', async () => {
    const crossCenterSuffixes = [
      `?centerId=${dairyA.centerBId}`,
      '?allCenters=true',
      '?scope=ALL',
      '?centerId=ALL',
      '?centerId=*',
    ];

    for (const actor of [centerManagerA, pinnedDairyAdminA, reportsOnlyStaffA]) {
      for (const ep of FOUR_REPORT_ENDPOINTS) {
        for (const suffix of crossCenterSuffixes) {
          const res = await api
            .get(`${ep}${suffix}`)
            .set('Authorization', `Bearer ${actor.token}`);
          assert.equal(res.status, 403, `Expected 403 on ${ep}${suffix} for ${actor.fullName}, got ${res.status}`);
          assert.doesNotMatch(JSON.stringify(res.body), /Beta|DEV-BETA-B|CONFLICT_BETA_B/);
        }

        // x-center-id header spoofing Center B also denied
        const hdrRes = await api
          .get(ep)
          .set('Authorization', `Bearer ${actor.token}`)
          .set('x-center-id', dairyA.centerBId);
        assert.equal(hdrRes.status, 403, `Expected 403 on ${ep} with spoofed x-center-id header`);
      }
    }
  });

  it('3. Multi-center staff (A+C) sees A+C without B; can filter to C; denied on B', async () => {
    const msAC = await api
      .get('/api/v1/reports/milk-sales')
      .set('Authorization', `Bearer ${multiCenterMgrAC.token}`);
    assert.equal(msAC.status, 200);
    assert.equal(msAC.body.data.retailSales.length, 2); // Alpha A + Booth Charlie C
    assert.ok(msAC.body.data.retailSales.every((r) => [dairyA.centerAId, centerCId].includes(r.centerId)));
    assert.doesNotMatch(JSON.stringify(msAC.body), /Dairy Parlor Beta B Secret|Plant Beta B Secret Buyer/);

    const msOnlyC = await api
      .get(`/api/v1/reports/milk-sales?centerId=${centerCId}`)
      .set('Authorization', `Bearer ${multiCenterMgrAC.token}`);
    assert.equal(msOnlyC.status, 200);
    assert.equal(msOnlyC.body.data.retailSales.length, 1);
    assert.equal(msOnlyC.body.data.retailSales[0].buyerName, 'Booth Charlie C');

    const dhAC = await api
      .get('/api/v1/reports/device-health')
      .set('Authorization', `Bearer ${multiCenterMgrAC.token}`);
    assert.equal(dhAC.status, 200);
    assert.equal(dhAC.body.data.devices.length, 2);
    assert.doesNotMatch(JSON.stringify(dhAC.body), /DEV-BETA-B-SECRET/);

    const blockedB = await api
      .get(`/api/v1/reports/farmer-outstanding?centerId=${dairyA.centerBId}`)
      .set('Authorization', `Bearer ${multiCenterMgrAC.token}`);
    assert.equal(blockedB.status, 403);
  });

  it('4. Revoked, missing, inactive-pinned, foreign-org, and invalid center pins FAIL CLOSED across all 4 endpoints', async () => {
    for (const ep of FOUR_REPORT_ENDPOINTS) {
      // Revoked DB assignment with valid stale JWT centerId
      const rev = await api.get(ep).set('Authorization', `Bearer ${revokedCenterMgr.token}`);
      assert.equal(rev.status, 403, `Expected 403 for revoked assignment on ${ep}, got ${rev.status}`);

      // Missing assignment (unassigned CENTER_MANAGER)
      const miss = await api.get(ep).set('Authorization', `Bearer ${missingCenterMgr.token}`);
      assert.equal(miss.status, 403, `Expected 403 for missing assignment on ${ep}, got ${miss.status}`);

      // DAIRY_ADMIN pinned ONLY to INACTIVE center must NOT escalate to org-wide
      const inact = await api.get(ep).set('Authorization', `Bearer ${inactivePinnedAdmin.token}`);
      assert.equal(inact.status, 403, `Expected 403 for inactive-center DAIRY_ADMIN on ${ep}, got ${inact.status}`);

      // Foreign-organization center assignment fails closed
      const forAssign = await api.get(ep).set('Authorization', `Bearer ${foreignPinnedMgr.token}`);
      assert.equal(forAssign.status, 403, `Expected 403 for foreign-assigned mgr on ${ep}, got ${forAssign.status}`);

      // Foreign-organization centerId query parameter denied for BOTH Owner & Center Manager
      const ownerForeign = await api
        .get(`${ep}?centerId=${dairyB.centerAId}`)
        .set('Authorization', `Bearer ${ownerA.token}`);
      assert.equal(ownerForeign.status, 403, `Expected 403 for owner querying foreign org center on ${ep}`);

      const mgrForeign = await api
        .get(`${ep}?centerId=${dairyB.centerAId}`)
        .set('Authorization', `Bearer ${centerManagerA.token}`);
      assert.equal(mgrForeign.status, 403, `Expected 403 for center mgr querying foreign org center on ${ep}`);

      // Inactive center within own org queried by Owner fails closed (verifyCenterBelongsToOrg checks ACTIVE)
      const ownerInactive = await api
        .get(`${ep}?centerId=${inactiveCenterDId}`)
        .set('Authorization', `Bearer ${ownerA.token}`);
      assert.equal(ownerInactive.status, 403, `Expected 403 for owner querying inactive center on ${ep}`);

      // Invalid malformed center UUID fails closed cleanly
      const ownerBadUuid = await api
        .get(`${ep}?centerId=invalid-center-pin`)
        .set('Authorization', `Bearer ${ownerA.token}`);
      assert.ok([400, 403].includes(ownerBadUuid.status), `Expected 400/403 on malformed centerId, got ${ownerBadUuid.status}`);

      const mgrBadUuid = await api
        .get(`${ep}?centerId=invalid-center-pin`)
        .set('Authorization', `Bearer ${centerManagerA.token}`);
      assert.ok([400, 403].includes(mgrBadUuid.status), `Expected 400/403 on mgr malformed centerId, got ${mgrBadUuid.status}`);

      // Farmer, Super Admin, and permission-revoked Owner all denied
      const farmerBlock = await api.get(ep).set('Authorization', `Bearer ${farmerA.customerToken}`);
      assert.equal(farmerBlock.status, 403);
      const superBlock = await api
        .get(ep)
        .set('Authorization', `Bearer ${superAdminActor.token}`)
        .set('x-dairy-tenant-id', dairyA.orgId);
      assert.equal(superBlock.status, 403);
      const adminRevBlock = await api.get(ep).set('Authorization', `Bearer ${adminRevokedPerms.token}`);
      assert.equal(adminRevBlock.status, 403, `Expected 403 for revoked admin on ${ep}`);

      if (ep !== '/api/v1/reports/staff-activity') {
        const ownerRevBlock = await api.get(ep).set('Authorization', `Bearer ${ownerRevokedPerms.token}`);
        assert.equal(ownerRevBlock.status, 403, `Expected 403 for revoked owner on ${ep}`);
      }
    }
  });

  it('5. Database assignment-resolution lookup failure FAILS CLOSED (503) without falling back to org-wide across all 4 endpoints', async () => {
    const origGetStrict = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);
    tenantDbManager.getStrictTenantDb = async (orgId) => {
      const realDb = await origGetStrict(orgId);
      if (orgId !== dairyA.orgId) return realDb;
      return {
        ...realDb,
        query: async (sql, params) => {
          if (typeof sql === 'string' && /FROM\s+user_center_assignments/i.test(sql)) {
            throw Object.assign(new Error('connect ECONNREFUSED user_center_assignments'), {
              code: 'ECONNREFUSED',
            });
          }
          return realDb.query(sql, params);
        },
        withTransaction: realDb.withTransaction.bind(realDb),
      };
    };

    try {
      for (const actor of [centerManagerA, unpinnedAdmin, ownerA]) {
        for (const ep of FOUR_REPORT_ENDPOINTS) {
          const errRes = await api
            .get(ep)
            .set('Authorization', `Bearer ${actor.token}`);
          assert.equal(
            errRes.status,
            503,
            `Expected fail-closed 503 on DB error for ${actor.fullName} @ ${ep}, got ${errRes.status}: ${JSON.stringify(errRes.body)}`
          );
          assert.doesNotMatch(JSON.stringify(errRes.body), /ECONNREFUSED|user_center_assignments|Tea Shop Alpha|Farmer Beta/);
        }
      }
    } finally {
      tenantDbManager.getStrictTenantDb = origGetStrict;
    }
  });

  it('6. Authorized Owner and unpinned Admin/Accountant preserve full org-wide data and valid Center B drilldown', async () => {
    // Org-wide full visibility across A+B+C (and NULL audit log)
    for (const actor of [ownerA, unpinnedAdmin]) {
      const ms = await api.get('/api/v1/reports/milk-sales').set('Authorization', `Bearer ${actor.token}`);
      assert.equal(ms.status, 200);
      assert.equal(ms.body.data.retailSales.length, 3);
      assert.equal(ms.body.data.bulkDispatches.length, 2);
      assert.equal(ms.body.data.summary.rfidDebitCount, 2);

      const sa = await api.get('/api/v1/reports/staff-activity').set('Authorization', `Bearer ${actor.token}`);
      assert.equal(sa.status, 200);
      const actions = sa.body.data.recentAuditEvents.map((e) => e.action);
      assert.ok(actions.includes('CENTER_A_AUDIT_EVENT'));
      assert.ok(actions.includes('CENTER_B_SECRET_AUDIT_EVENT'));
      assert.ok(actions.includes('ORG_NULL_CENTER_AUDIT_SECRET'));

      const dh = await api.get('/api/v1/reports/device-health').set('Authorization', `Bearer ${actor.token}`);
      assert.equal(dh.status, 200);
      assert.equal(dh.body.data.devices.length, 3);
      assert.equal(dh.body.data.syncConflicts.length, 2);

      // Single-center drilldown by Owner to Center B returns strictly Center B
      const msB = await api
        .get(`/api/v1/reports/milk-sales?centerId=${dairyA.centerBId}`)
        .set('Authorization', `Bearer ${actor.token}`);
      assert.equal(msB.status, 200);
      assert.equal(msB.body.data.retailSales.length, 1);
      assert.equal(msB.body.data.retailSales[0].buyerName, 'Dairy Parlor Beta B Secret');
      assert.doesNotMatch(JSON.stringify(msB.body), /Tea Shop Alpha A|Booth Charlie C/);
    }

    const foAcc = await api
      .get('/api/v1/reports/farmer-outstanding')
      .set('Authorization', `Bearer ${unpinnedAccountant.token}`);
    assert.equal(foAcc.status, 200);
    assert.equal(foAcc.body.data.summary.farmersCount, 3);
    assert.equal(foAcc.body.data.summary.totalActiveAdvances, 2950); // 700 + 1900 + 350
  });
});
