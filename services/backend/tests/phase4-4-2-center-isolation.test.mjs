import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService, withTestClock } from './test-harness.mjs';

const TEST_MORNING_CLOCK = '2026-12-18T08:30:00+05:30';

const sharedTypes = await import('@dfarm/shared-types');
const { resolveStaffCenterScope } = await import('../dist/presentation/middleware/centerScope.js');

async function createCenter(tenant, { code, name, status = 'ACTIVE' }) {
  const centerId = crypto.randomUUID();
  await tenant.controlDb.query(
    `INSERT INTO dairy_centers (
       id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, '10 Main St', 'Anand', 'Anand', 'Gujarat', '388001', '+919900001122', $5, NOW(), NOW());`,
    [centerId, tenant.orgId, code, name, status]
  );
  await tenant.tenantDb.query(
    `INSERT INTO dairy_centers (
       id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, '10 Main St', 'Anand', 'Anand', 'Gujarat', '388001', '+919900001122', $5, NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [centerId, tenant.orgId, code, name, status]
  );
  return centerId;
}

async function seedStaffActor(
  tenant,
  {
    role,
    dbRole = undefined,
    fullName,
    centerIds = [],
    markPrimary = true,
    tokenCenterId = undefined,
    permissionsOverride = undefined,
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
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE', NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone, effectiveDbRole]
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
    ...(permissionsOverride ? { permissions: permissionsOverride } : {}),
  });

  return { userId, role, fullName, phone, token, centerIds };
}

async function seedCenterCollectionAndPayable(
  tenant,
  farmer,
  { centerId, liters, rate, businessDate, deviceIdentifier }
) {
  const chartId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active, created_at)
     VALUES ($1, $2, $3, 'Isolation Chart', 'COW', 'GRID', TRUE, NOW())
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
     VALUES ($1, 'MORNING', '05:00:00'::time, '11:59:59'::time, 30, TRUE)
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
     ) VALUES ($1, $2, $3, $4, $5, 'MORNING', 'COW', 'SUPERVISOR_MANUAL', 'COMPLETED', gen_random_uuid(), NOW(), NOW(), $6, $7);`,
    [intakeSessionId, centerId, farmer.customerId, businessDate, shiftId, tenant.operatorId, deviceIdentifier]
  );

  const kioskSessionId = crypto.randomUUID();
  const sessionCode = `SH-ISO-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  await tenant.tenantDb.query(
    `INSERT INTO kiosk_shift_sessions (
       id, session_code, organization_id, center_id, business_date, shift, status,
       opened_at, opening_operator_id, device_identifier, total_liters, cow_liters, transaction_count, total_amount
     ) VALUES ($1, $2, $3, $4, $5::date, 'MORNING', 'OPEN', NOW(), $6, $7, $8, $8, 1, $9);`,
    [
      kioskSessionId,
      sessionCode,
      tenant.orgId,
      centerId,
      businessDate,
      tenant.operatorId,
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
       business_date, shift_type, milk_category, net_weight,
       fat_percentage, snf_percentage, applied_rate_per_unit,
       total_amount, rate_chart_version_id,
       client_intake_uuid, idempotency_key, transaction_status, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7::date, 'MORNING', 'COW', $8, 4.0, 8.5, $9, $10, $11, $1, $12, 'COMPLETED', NOW());`,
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
      `ISO-COLL-${collId}`,
    ]
  );

  await tenant.tenantDb.query(
    `UPDATE customer_ledger_accounts SET current_balance = current_balance + $1, updated_at = NOW() WHERE customer_id = $2;`,
    [totalAmount, farmer.customerId]
  );

  await tenant.tenantDb.query(
    `INSERT INTO devices (
       id, organization_id, center_id, device_identifier, device_type,
       device_token_hash, status, is_blocked, last_seen_at, created_at
     ) VALUES ($1, $2, $3, $4, 'COUNTER_TERMINAL', $5, 'ACTIVE', FALSE, NOW(), NOW());`,
    [crypto.randomUUID(), tenant.orgId, centerId, deviceIdentifier, crypto.createHash('sha256').update(deviceIdentifier).digest('hex')]
  );

  return { kioskSessionId, sessionCode, totalAmount };
}

describe('Gate 4.4.2: Server-Side Center Authorization & Data Isolation', () => {
  let dairyA;
  let dairyB;
  let centerCId;
  let todayDate;

  let ownerA;
  let primaryAdminA;
  let centerAManager;
  let centerADairyAdmin;
  let centerASupervisor;
  let centerAOperator;
  let centerARegOfficer;
  let centerAInvManager;
  let unpinnedInvManager;
  let centerAAccountant;
  let unpinnedAccountant;
  let multiCenterMgr;
  let branchMgrCenterA;
  let unassignedMgr;
  let revokedOp;
  let revokedOwner;
  let platformOp;

  let farmerA;
  let farmerB;
  let pendingFarmerA;
  let pendingFarmerB;
  let pendingApproveTargetB;
  let dairyBFarmer;

  let sessionAInfo;
  let sessionBInfo;
  let feedProductId;

  before(async () => {
    dairyA = await seedIsolatedDairyTenant({
      dairyCode: 'ISOA1',
      dairyName: 'Sahyadri Isolation Dairy A',
      adminRole: 'DAIRY_OWNER',
    });
    dairyB = await seedIsolatedDairyTenant({
      dairyCode: 'ISOB1',
      dairyName: 'Neighbor Isolation Dairy B',
      adminRole: 'DAIRY_OWNER',
    });
    centerCId = await createCenter(dairyA, { code: 'CTR-C', name: 'East Annex Center' });
    todayDate = sharedTypes.formatDateInTimeZone(new Date(TEST_MORNING_CLOCK), 'Asia/Kolkata');

    // Primary & Owner staff
    ownerA = dairyA.adminToken;
    primaryAdminA = await seedStaffActor(dairyA, {
      role: 'PRIMARY_DAIRY_ADMIN',
      fullName: 'Primary Owner Admin',
      centerIds: [dairyA.centerAId],
    });
    centerADairyAdmin = await seedStaffActor(dairyA, {
      role: 'DAIRY_ADMIN',
      fullName: 'Center A Bounded Admin',
      centerIds: [dairyA.centerAId],
    });
    centerAManager = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Center A Manager',
      centerIds: [dairyA.centerAId],
    });
    centerASupervisor = await seedStaffActor(dairyA, {
      role: 'SUPERVISOR',
      fullName: 'Center A Supervisor',
      centerIds: [dairyA.centerAId],
    });
    centerAOperator = await seedStaffActor(dairyA, {
      role: 'COLLECTION_OPERATOR',
      fullName: 'Center A Operator',
      centerIds: [dairyA.centerAId],
    });
    centerARegOfficer = await seedStaffActor(dairyA, {
      role: 'REGISTRATION_OFFICER',
      fullName: 'Center A Reg Officer',
      centerIds: [dairyA.centerAId],
    });
    centerAInvManager = await seedStaffActor(dairyA, {
      role: 'INVENTORY_MANAGER',
      fullName: 'Center A Inventory Mgr',
      centerIds: [dairyA.centerAId],
    });
    unpinnedInvManager = await seedStaffActor(dairyA, {
      role: 'INVENTORY_MANAGER',
      fullName: 'Org-Wide Unpinned Inv Mgr',
      centerIds: [],
    });
    centerAAccountant = await seedStaffActor(dairyA, {
      role: 'ACCOUNTANT',
      fullName: 'Center A Accountant',
      centerIds: [dairyA.centerAId],
    });
    unpinnedAccountant = await seedStaffActor(dairyA, {
      role: 'ACCOUNTANT',
      fullName: 'Org-Wide Unpinned Accountant',
      centerIds: [],
    });
    multiCenterMgr = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Multi Center A+C Mgr',
      centerIds: [dairyA.centerAId, centerCId],
      markPrimary: false,
    });
    branchMgrCenterA = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      dbRole: 'CENTER_MANAGER',
      fullName: 'Center A Branch Mgr',
      centerIds: [dairyA.centerAId],
    });
    unassignedMgr = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Unassigned Center Mgr',
      centerIds: [],
    });
    revokedOp = await seedStaffActor(dairyA, {
      role: 'COLLECTION_OPERATOR',
      fullName: 'Revoked Assignment Op',
      centerIds: [dairyA.centerAId],
      tokenCenterId: dairyA.centerAId,
    });
    revokedOwner = await seedStaffActor(dairyA, {
      role: 'DAIRY_OWNER',
      fullName: 'Revoked Permissions Owner',
      centerIds: [dairyA.centerAId],
    });
    const platformOpId = crypto.randomUUID();
    await dairyA.controlDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, NULL, 'platform-op-iso', 'Platform Operator', 'platform-iso@test.local', '+919988776655', 'PLATFORM_OPERATOR', 'PLATFORM_OPERATOR', 'ACTIVE', NOW(), NOW());`,
      [platformOpId]
    );
    platformOp = tokenService.signToken({
      userId: platformOpId,
      role: 'PLATFORM_OPERATOR',
      actorType: 'STAFF',
      fullName: 'Platform Operator',
    });

    // Farmers across Center A & Center B (+ Dairy B)
    farmerA = await seedApprovedFarmer(dairyA, {
      farmerCode: 'FA-101',
      fullName: 'Ganesh Center A',
      centerId: dairyA.centerAId,
      milkCategory: 'COW',
    });
    farmerB = await seedApprovedFarmer(dairyA, {
      farmerCode: 'FB-201',
      fullName: 'Ramesh Center B',
      centerId: dairyA.centerBId,
      milkCategory: 'COW',
    });
    pendingFarmerA = await seedApprovedFarmer(dairyA, {
      farmerCode: 'PA-901',
      fullName: 'Pending Farmer A',
      centerId: dairyA.centerAId,
      registrationStatus: 'PENDING_APPROVAL',
      status: 'DRAFT',
    });
    pendingFarmerB = await seedApprovedFarmer(dairyA, {
      farmerCode: 'PB-902',
      fullName: 'Pending Farmer B',
      centerId: dairyA.centerBId,
      registrationStatus: 'PENDING_APPROVAL',
      status: 'DRAFT',
    });
    pendingApproveTargetB = await seedApprovedFarmer(dairyA, {
      farmerCode: 'PB-903',
      fullName: 'Pending Target B',
      centerId: dairyA.centerBId,
      registrationStatus: 'PENDING_APPROVAL',
      status: 'DRAFT',
    });
    dairyBFarmer = await seedApprovedFarmer(dairyB, {
      farmerCode: 'DB-301',
      fullName: 'Dairy B Farmer',
      centerId: dairyB.centerAId,
      milkCategory: 'COW',
    });

    // Collections, active kiosk sessions, devices, and payable balances in BOTH Center A (40L @ 50 = Rs 2000) & Center B (90L @ 60 = Rs 5400)
    sessionAInfo = await seedCenterCollectionAndPayable(dairyA, farmerA, {
      centerId: dairyA.centerAId,
      liters: 40,
      rate: 50,
      businessDate: todayDate,
      deviceIdentifier: 'KIOSK-ISO-A',
    });
    sessionBInfo = await seedCenterCollectionAndPayable(dairyA, farmerB, {
      centerId: dairyA.centerBId,
      liters: 90,
      rate: 60,
      businessDate: todayDate,
      deviceIdentifier: 'KIOSK-ISO-B',
    });

    // Seed an active collection shift matching TEST_MORNING_CLOCK so Collection PWA intake test succeeds deterministically
    const currentShift = sharedTypes.resolveShiftInTimeZone(new Date(TEST_MORNING_CLOCK), 'Asia/Kolkata');
    await dairyA.tenantDb.query(
      `INSERT INTO collection_shifts (center_id, shift_type, start_time, end_time, grace_period_minutes, is_active)
       VALUES ($1, $2, '00:00:00'::time, '23:59:59'::time, 30, TRUE)
       ON CONFLICT (center_id, shift_type) DO UPDATE SET start_time = '00:00:00'::time, end_time = '23:59:59'::time, is_active = TRUE;`,
      [dairyA.centerAId, currentShift]
    );

    // Feed product stocked in Center A (25 bags) and Center B (80 bags), plus Center B cash/purchase records
    const prodRes = await api
      .post('/api/v1/feed/products')
      .set('Authorization', `Bearer ${ownerA}`)
      .send({
        name: 'Gold Dairy Ration',
        code: 'GDR-442',
        baseUnit: 'BAG',
        defaultPurchasePrice: 900,
        sellingPrice: 1100,
        minimumStockLevel: 5,
      });
    assert.equal(prodRes.status, 201, JSON.stringify(prodRes.body));
    feedProductId = prodRes.body.data.id;

    const stkA = await api
      .post('/api/v1/feed/stock')
      .set('Authorization', `Bearer ${ownerA}`)
      .send({
        productId: feedProductId,
        quantity: 25,
        centerId: dairyA.centerAId,
        unitCost: 900,
        idempotencyKey: 'iso-stk-a-25',
      });
    assert.ok([200, 201].includes(stkA.status), JSON.stringify(stkA.body));

    const stkB = await api
      .post('/api/v1/feed/stock')
      .set('Authorization', `Bearer ${ownerA}`)
      .send({
        productId: feedProductId,
        quantity: 80,
        centerId: dairyA.centerBId,
        unitCost: 900,
        idempotencyKey: 'iso-stk-b-80',
      });
    assert.ok([200, 201].includes(stkB.status), JSON.stringify(stkB.body));

    // Feed cash sale in Center B so Center B movement/sale/cash-ledger records exist
    const saleB = await api
      .post('/api/v1/feed/sales')
      .set('Authorization', `Bearer ${ownerA}`)
      .send({
        customerId: farmerB.customerId,
        productId: feedProductId,
        quantity: 5,
        centerId: dairyA.centerBId,
        paymentMode: 'CASH',
        idempotencyKey: 'iso-sale-b-5',
      });
    assert.ok([200, 201].includes(saleB.status), JSON.stringify(saleB.body));

    // Dairy Treasury cash book entry & payment batch so Accountant org-wide isolation can be proven
    await dairyA.tenantDb.query(
      `INSERT INTO dairy_cash_bank_entries (
         id, organization_id, entry_date, entry_type, payment_channel, direction, amount,
         description, idempotency_key, actor_id, occurred_at
       ) VALUES ($1, $2, $3::date, 'OPENING_FLOAT', 'CASH', 'INFLOW', 15000, 'Dairy treasury float', 'iso-treasury-1', $4, NOW());`,
      [crypto.randomUUID(), dairyA.orgId, todayDate, dairyA.adminId]
    );
    await dairyA.tenantDb.query(
      `INSERT INTO payment_batches (
         id, organization_id, batch_number, payment_method, status, total_beneficiaries,
         total_amount, idempotency_key, created_by
       ) VALUES ($1, $2, 'BATCH-ISO-001', 'BANK_TRANSFER', 'DRAFT', 2, 7400.00, 'iso-batch-001', $3);`,
      [crypto.randomUUID(), dairyA.orgId, dairyA.adminId]
    );
  });

  it('1, 2 & 3. Dashboard metrics: Center A allowed with strict center filtering; Center B and omitted centerId denied (403) without org-wide fallback', async () => {
    // 1. Center A staff explicitly requesting Center A gets ONLY Center A metrics
    const centerARes = await api
      .get(`/api/v1/dashboard/metrics?centerId=${dairyA.centerAId}&businessDate=${todayDate}`)
      .set('Authorization', `Bearer ${centerAManager.token}`);
    assert.equal(centerARes.status, 200, JSON.stringify(centerARes.body));
    assert.equal(Number(centerARes.body.data.todayCollection.totalLiters), 40);
    assert.equal(Number(centerARes.body.data.todayCollection.totalAmount), 2000);
    assert.equal(Number(centerARes.body.data.customers.activeCustomers), 1);
    assert.equal(Number(centerARes.body.data.customers.pendingApprovals), 1);
    assert.equal(Number(centerARes.body.data.finance.pendingCustomerBalances), 2000);
    assert.equal(Number(centerARes.body.data.systemStatus.connectedDevicesCount), 1);
    assert.equal(Number(centerARes.body.data.inventory.totalProducts), 1);

    // Bounded DAIRY_ADMIN with Center A assignment also gets Center A metrics only
    const adminCenterARes = await api
      .get(`/api/v1/dashboard/metrics?centerId=${dairyA.centerAId}&businessDate=${todayDate}`)
      .set('Authorization', `Bearer ${centerADairyAdmin.token}`);
    assert.equal(adminCenterARes.status, 200);
    assert.equal(Number(adminCenterARes.body.data.todayCollection.totalLiters), 40);

    // 2. Center A staff requesting Center B -> HTTP 403
    for (const token of [centerAManager.token, centerADairyAdmin.token, centerAAccountant.token]) {
      const crossRes = await api
        .get(`/api/v1/dashboard/metrics?centerId=${dairyA.centerBId}`)
        .set('Authorization', `Bearer ${token}`);
      assert.equal(crossRes.status, 403, `Expected 403 for centerBId: ${JSON.stringify(crossRes.body)}`);
    }

    // 3. Center A staff omitting centerId OR passing ?centerId=ALL -> HTTP 403 (no org-wide fallback)
    for (const url of [
      '/api/v1/dashboard/metrics',
      '/api/v1/dashboard/metrics?centerId=ALL',
      '/api/v1/dashboard/metrics?allCenters=true',
      '/api/v1/dashboard/summary',
    ]) {
      const unscopedMgr = await api.get(url).set('Authorization', `Bearer ${centerAManager.token}`);
      assert.equal(unscopedMgr.status, 403, `Unscoped ${url} for CENTER_MANAGER must fail: ${unscopedMgr.status}`);
      const unscopedBoundedAdmin = await api.get(url).set('Authorization', `Bearer ${centerADairyAdmin.token}`);
      assert.equal(unscopedBoundedAdmin.status, 403, `Unscoped ${url} for center-bound DAIRY_ADMIN must fail`);
    }
  });

  it('4 & 9. Collection sessions: Center A gets only Center A; ?centerId=B, ?centerId=ALL, and cross-center /sessions/active rejected with 403 and zero side effects', async () => {
    // Omitted centerId returns ONLY Center A sessions (never Center B!)
    const opSessions = await api
      .get('/api/v1/collections/sessions')
      .set('Authorization', `Bearer ${centerAOperator.token}`);
    assert.equal(opSessions.status, 200, JSON.stringify(opSessions.body));
    assert.ok(opSessions.body.data.length >= 1);
    assert.ok(opSessions.body.data.every((s) => s.centerId === dairyA.centerAId));
    assert.equal(opSessions.body.data.some((s) => s.centerId === dairyA.centerBId), false);

    // Even CENTER_MANAGER (who has legacy collections:view_all token) cannot access all-center or Center B sessions
    for (const url of [
      `/api/v1/collections/sessions?centerId=${dairyA.centerBId}`,
      '/api/v1/collections/sessions?centerId=ALL',
      '/api/v1/collections/sessions?allCenters=true',
      '/api/v1/collections/sessions?scope=ALL',
    ]) {
      const blocked = await api.get(url).set('Authorization', `Bearer ${centerAManager.token}`);
      assert.equal(blocked.status, 403, `Expected 403 for ${url}: ${JSON.stringify(blocked.body)}`);
    }

    // Center A operator/supervisor/manager requesting Center B /sessions/active -> 403 and zero DB mutation on Center B session
    const beforeSessB = await dairyA.tenantDb.query(
      `SELECT id, status, closed_at FROM kiosk_shift_sessions WHERE id = $1;`,
      [sessionBInfo.kioskSessionId]
    );
    const activeBlocked = await api
      .get(`/api/v1/collections/sessions/active?centerId=${dairyA.centerBId}`)
      .set('Authorization', `Bearer ${centerASupervisor.token}`);
    assert.equal(activeBlocked.status, 403);
    const headerBlocked = await api
      .get('/api/v1/collections/sessions/active')
      .set('Authorization', `Bearer ${centerAOperator.token}`)
      .set('X-Center-Id', dairyA.centerBId);
    assert.equal(headerBlocked.status, 403);

    // Multi-center staff without explicit centerId -> 403 (NO org-first center fallback!)
    const multiNoCenter = await api
      .get('/api/v1/collections/sessions/active')
      .set('Authorization', `Bearer ${multiCenterMgr.token}`);
    assert.equal(multiNoCenter.status, 403);

    const afterSessB = await dairyA.tenantDb.query(
      `SELECT id, status, closed_at FROM kiosk_shift_sessions WHERE id = $1;`,
      [sessionBInfo.kioskSessionId]
    );
    assert.deepEqual(afterSessB.rows[0], beforeSessB.rows[0]);
  });

  it('5. Customer directory, pending approvals & approve/reject: Center A Reg Officer sees only Center A farmers and is denied Center B', async () => {
    const dirA = await api
      .get('/api/v1/customers')
      .set('Authorization', `Bearer ${centerAManager.token}`);
    assert.equal(dirA.status, 200);
    assert.ok(dirA.body.data.every((c) => c.centerId === dairyA.centerAId));
    assert.equal(dirA.body.data.some((c) => c.id === farmerB.customerId), false);

    const dirBlockedB = await api
      .get(`/api/v1/customers?centerId=${dairyA.centerBId}`)
      .set('Authorization', `Bearer ${centerAManager.token}`);
    assert.equal(dirBlockedB.status, 403);

    const detailBlockedB = await api
      .get(`/api/v1/customers/${farmerB.customerId}`)
      .set('Authorization', `Bearer ${centerAManager.token}`);
    assert.equal(detailBlockedB.status, 403);

    // Registration Officer /pending: ONLY pendingFarmerA, NEVER pendingFarmerB
    const pendingRes = await api
      .get('/api/v1/customers/pending')
      .set('Authorization', `Bearer ${centerARegOfficer.token}`);
    assert.equal(pendingRes.status, 200, JSON.stringify(pendingRes.body));
    const pendingIds = pendingRes.body.data.map((r) => r.id);
    assert.ok(pendingIds.includes(pendingFarmerA.customerId));
    assert.equal(pendingIds.includes(pendingFarmerB.customerId), false);
    assert.equal(pendingIds.includes(pendingApproveTargetB.customerId), false);

    // Direct ?centerId=B or ?allCenters=true -> 403
    assert.equal(
      (
        await api
          .get(`/api/v1/customers/pending?centerId=${dairyA.centerBId}`)
          .set('Authorization', `Bearer ${centerARegOfficer.token}`)
      ).status,
      403
    );
    assert.equal(
      (
        await api
          .get('/api/v1/customers/pending?allCenters=true')
          .set('Authorization', `Bearer ${centerARegOfficer.token}`)
      ).status,
      403
    );

    // Cross-center approve/reject blocked for center-bound manager
    const appBlocked = await api
      .post(`/api/v1/customers/${pendingApproveTargetB.customerId}/approve`)
      .set('Authorization', `Bearer ${centerAManager.token}`)
      .send({});
    assert.equal(appBlocked.status, 403);

    // Center A Manager CAN approve Center A pending farmer
    const appOk = await api
      .post(`/api/v1/customers/${pendingFarmerA.customerId}/approve`)
      .set('Authorization', `Bearer ${centerAManager.token}`)
      .send({});
    assert.equal(appOk.status, 200, JSON.stringify(appOk.body));

    // Directory-sync omits Center B customers and tombstones for Center A bounded staff
    const syncA = await api
      .get('/api/v1/customers/directory-sync')
      .set('Authorization', `Bearer ${centerADairyAdmin.token}`);
    assert.equal(syncA.status, 200);
    assert.equal(syncA.body.customers.some((c) => c.id === farmerB.customerId), false);
    assert.equal(syncA.body.tombstones.some((t) => t.customerId === farmerB.customerId), false);
  });

  it('6. Feed APIs: center-bound INVENTORY_MANAGER gets only Center A stock (25, not 100) and 403 on Center B / ALL / financial-summary', async () => {
    const prodsA = await api
      .get('/api/v1/feed/products')
      .set('Authorization', `Bearer ${centerAInvManager.token}`);
    assert.equal(prodsA.status, 200, JSON.stringify(prodsA.body));
    const gdr = prodsA.body.data.find((p) => p.id === feedProductId);
    assert.ok(gdr);
    // Center A has 25, Center B had 80-5=75 -> center-bound manager MUST only see 25!
    assert.equal(Number(gdr.currentStock), 25);

    assert.equal(
      (
        await api
          .get(`/api/v1/feed/products?centerId=${dairyA.centerBId}`)
          .set('Authorization', `Bearer ${centerAInvManager.token}`)
      ).status,
      403
    );
    assert.equal(
      (
        await api
          .get('/api/v1/feed/products?centerId=ALL')
          .set('Authorization', `Bearer ${centerAInvManager.token}`)
      ).status,
      403
    );
    assert.equal(
      (
        await api
          .get('/api/v1/feed/financial-summary')
          .set('Authorization', `Bearer ${centerAInvManager.token}`)
      ).status,
      403
    );
    assert.equal(
      (
        await api
          .get(`/api/v1/feed/movements?centerId=${dairyA.centerBId}`)
          .set('Authorization', `Bearer ${centerAInvManager.token}`)
      ).status,
      403
    );
    // Center A movements do not contain Center B movements
    const movA = await api
      .get('/api/v1/feed/movements')
      .set('Authorization', `Bearer ${centerAInvManager.token}`);
    assert.equal(movA.status, 200);
    assert.ok(movA.body.data.every((m) => m.centerId === dairyA.centerAId));

    // Unpinned org-wide INVENTORY_MANAGER (no center assignments) sees full org stock (25 + 75 = 100) and financial-summary
    const prodsOrg = await api
      .get('/api/v1/feed/products')
      .set('Authorization', `Bearer ${unpinnedInvManager.token}`);
    assert.equal(prodsOrg.status, 200);
    const gdrOrg = prodsOrg.body.data.find((p) => p.id === feedProductId);
    assert.equal(Number(gdrOrg.currentStock), 100);
    const finOrg = await api
      .get('/api/v1/feed/financial-summary')
      .set('Authorization', `Bearer ${unpinnedInvManager.token}`);
    assert.equal(finOrg.status, 200);
  });

  it('7. Accountant isolation: center-bound ACCOUNTANT denied /reports/cash-bank-book, /payments/batches, /feed/financial-summary; unpinned ACCOUNTANT allowed', async () => {
    for (const path of [
      '/api/v1/reports/cash-bank-book',
      '/api/v1/payments/batches',
      '/api/v1/feed/financial-summary',
    ]) {
      const blocked = await api
        .get(path)
        .set('Authorization', `Bearer ${centerAAccountant.token}`);
      assert.equal(blocked.status, 403, `Center-bound ACCOUNTANT must be blocked from ${path}: ${blocked.status}`);

      const allowedOrg = await api
        .get(path)
        .set('Authorization', `Bearer ${unpinnedAccountant.token}`);
      assert.equal(allowedOrg.status, 200, `Unpinned ACCOUNTANT should access ${path}: ${JSON.stringify(allowedOrg.body)}`);
    }

    // Center-bound ACCOUNTANT payable-customers contains only Center A farmers
    const payableA = await api
      .get('/api/v1/payments/payable-customers')
      .set('Authorization', `Bearer ${centerAAccountant.token}`);
    assert.equal(payableA.status, 200);
    assert.ok(payableA.body.data.every((c) => c.centerId === dairyA.centerAId));
    assert.equal(payableA.body.data.some((c) => c.customerId === farmerB.customerId), false);
  });

  it('8. Authorized Owner & Primary Admin retain full org-wide access while revoked server permissions deny even DAIRY_OWNER', async () => {
    const ownerDash = await api
      .get(`/api/v1/dashboard/metrics?businessDate=${todayDate}`)
      .set('Authorization', `Bearer ${ownerA}`);
    assert.equal(ownerDash.status, 200, JSON.stringify(ownerDash.body));
    assert.equal(Number(ownerDash.body.data.todayCollection.totalLiters), 130); // 40 (Center A) + 90 (Center B)
    assert.equal(Number(ownerDash.body.data.systemStatus.connectedDevicesCount), 2);
    assert.equal(Number(ownerDash.body.data.finance.pendingCustomerBalances), 7400);

    // Owner filtering explicitly by ?centerId=centerBId gets Center B ONLY
    const ownerCenterB = await api
      .get(`/api/v1/dashboard/metrics?centerId=${dairyA.centerBId}&businessDate=${todayDate}`)
      .set('Authorization', `Bearer ${primaryAdminA.token}`);
    assert.equal(ownerCenterB.status, 200);
    assert.equal(Number(ownerCenterB.body.data.todayCollection.totalLiters), 90);
    assert.equal(Number(ownerCenterB.body.data.finance.pendingCustomerBalances), 5400);

    // Revoke Owner operational permissions via server override API -> effective permissions enforce DENY (no role-name grant!)
    for (const permKey of [
      'reports:dairy_read',
      'collections:view_all',
      'collections:read',
      'accounts:cashbook_read',
      'billing:read',
      'billing:manage',
      'dairy:read_staff',
      'dairy:manage_staff',
    ]) {
      const revRes = await api
        .post(`/api/v1/staff/${revokedOwner.userId}/permissions`)
        .set('Authorization', `Bearer ${ownerA}`)
        .send({
          permissionKey: permKey,
          grantType: 'REVOKE',
          reason: 'Gate 4.4.2 server authority revocation verification',
        });
      assert.equal(revRes.status, 200, JSON.stringify(revRes.body));
    }

    const revokedSessions = await api
      .get('/api/v1/collections/sessions')
      .set('Authorization', `Bearer ${revokedOwner.token}`);
    assert.equal(revokedSessions.status, 403);
    const revokedCashBook = await api
      .get('/api/v1/reports/cash-bank-book')
      .set('Authorization', `Bearer ${revokedOwner.token}`);
    assert.equal(revokedCashBook.status, 403);
    const revokedBatches = await api
      .get('/api/v1/payments/batches')
      .set('Authorization', `Bearer ${revokedOwner.token}`);
    assert.equal(revokedBatches.status, 403);
    await assert.rejects(
      () =>
        resolveStaffCenterScope(
          {
            user: {
              userId: revokedOwner.userId,
              organizationId: dairyA.orgId,
              role: 'DAIRY_OWNER',
              actorType: 'STAFF',
              centerIds: [dairyA.centerAId],
              permissions: [],
            },
            query: {},
          },
          {
            organizationId: dairyA.orgId,
            requiredOrgPermissions: ['reports:dairy_read', 'collections:view_all'],
          }
        ),
      (err) => err?.statusCode === 403 && err?.code === 'PERMISSION_DENIED'
    );
  });

  it('10 & 11. Cross-dairy isolation, Platform Operator block, missing center assignment, revoked center assignment, and custom role fail-closed', async () => {
    // Cross-dairy access: Dairy B owner trying to read Dairy A center or customers -> 403
    assert.equal(
      (
        await api
          .get(`/api/v1/dashboard/metrics?centerId=${dairyA.centerAId}`)
          .set('Authorization', `Bearer ${dairyB.adminToken}`)
      ).status,
      403
    );
    assert.equal(
      (
        await api
          .get(`/api/v1/dashboard/metrics?centerId=${dairyB.centerAId}`)
          .set('Authorization', `Bearer ${ownerA}`)
      ).status,
      403
    );
    // Platform Operator denied from dairy operational routes
    assert.equal(
      (
        await api
          .get('/api/v1/reports/cash-bank-book')
          .set('Authorization', `Bearer ${platformOp}`)
      ).status,
      403
    );

    // Custom role / BRANCH_MANAGER bounded strictly to Center A
    const branchOk = await api
      .get(`/api/v1/customers?centerId=${dairyA.centerAId}`)
      .set('Authorization', `Bearer ${branchMgrCenterA.token}`);
    assert.equal(branchOk.status, 200);
    const branchDeniedB = await api
      .get(`/api/v1/customers?centerId=${dairyA.centerBId}`)
      .set('Authorization', `Bearer ${branchMgrCenterA.token}`);
    assert.equal(branchDeniedB.status, 403);

    // Direct centerScope resolver verification for BRANCH_MANAGER, custom/unknown role, missing actorType, and revoked centerId
    const branchScope = await resolveStaffCenterScope(
      {
        user: {
          userId: branchMgrCenterA.userId,
          organizationId: dairyA.orgId,
          centerId: dairyA.centerAId,
          centerIds: [dairyA.centerAId],
          role: 'BRANCH_MANAGER',
          actorType: 'STAFF',
          permissions: ['collections:view_session', 'customers:read'],
        },
        query: {},
      },
      { organizationId: dairyA.orgId }
    );
    assert.equal(branchScope.isOrganizationWide, false);
    assert.deepEqual(branchScope.allowedCenterIds, [dairyA.centerAId]);

    await assert.rejects(
      () =>
        resolveStaffCenterScope(
          {
            user: {
              userId: crypto.randomUUID(),
              organizationId: dairyA.orgId,
              role: 'CUSTOM_UNLISTED_ROLE',
              actorType: 'STAFF',
              centerIds: [],
              permissions: ['customers:read'],
            },
            query: {},
          },
          { organizationId: dairyA.orgId }
        ),
      (err) => err?.statusCode === 403 && err?.code === 'CENTER_ASSIGNMENT_REQUIRED'
    );

    await assert.rejects(
      () =>
        resolveStaffCenterScope(
          {
            user: {
              userId: crypto.randomUUID(),
              organizationId: dairyA.orgId,
              role: 'CUSTOM_UNLISTED_ROLE',
              actorType: 'UNKNOWN_ACTOR',
              centerIds: [dairyA.centerAId],
              permissions: ['customers:read'],
            },
            query: {},
          },
          { organizationId: dairyA.orgId }
        ),
      (err) => err?.statusCode === 403 && err?.code === 'ACTOR_FORBIDDEN'
    );

    // Missing center assignment on center-scoped role -> immediate 403
    for (const url of [
      `/api/v1/dashboard/metrics?centerId=${dairyA.centerAId}`,
      '/api/v1/collections/sessions',
      '/api/v1/customers',
      '/api/v1/feed/products',
    ]) {
      const noAssign = await api.get(url).set('Authorization', `Bearer ${unassignedMgr.token}`);
      assert.equal(noAssign.status, 403, `Expected 403 for unassigned CENTER_MANAGER on ${url}`);
    }

    // Revoking center assignment in DB immediately denies subsequent requests even with valid unexpired JWT
    await dairyA.controlDb.query(`DELETE FROM user_center_assignments WHERE user_id = $1;`, [revokedOp.userId]);
    await dairyA.tenantDb.query(`DELETE FROM user_center_assignments WHERE user_id = $1;`, [revokedOp.userId]);

    const afterRevoke = await api
      .get('/api/v1/collections/sessions')
      .set('Authorization', `Bearer ${revokedOp.token}`);
    assert.equal(afterRevoke.status, 403);
  });

  it('12. Existing Farmer Portal & Collection PWA operational workflows remain functional while cross-boundary requests stay blocked', async () => {
    // Farmer Portal: view own transactions & own center feed products; denied cross-center feed & staff routes
    const ownTxns = await api
      .get('/api/v1/collections/transactions')
      .set('Authorization', `Bearer ${farmerA.customerToken}`);
    assert.equal(ownTxns.status, 200, JSON.stringify(ownTxns.body));
    assert.ok(ownTxns.body.data.length >= 1);

    const ownFeed = await api
      .get('/api/v1/feed/products')
      .set('Authorization', `Bearer ${farmerA.customerToken}`);
    assert.equal(ownFeed.status, 200);
    const gdrFarmer = ownFeed.body.data.find((p) => p.id === feedProductId);
    assert.equal(Number(gdrFarmer.currentStock), 25);

    assert.equal(
      (
        await api
          .get(`/api/v1/feed/products?centerId=${dairyA.centerBId}`)
          .set('Authorization', `Bearer ${farmerA.customerToken}`)
      ).status,
      403
    );
    assert.equal(
      (
        await api
          .get('/api/v1/collections/sessions')
          .set('Authorization', `Bearer ${farmerA.customerToken}`)
      ).status,
      403
    );

    // Collection PWA: Center A Operator resolves active session and posts milk intake for Center A farmer
    await withTestClock(TEST_MORNING_CLOCK, async () => {
      const activeSess = await api
        .get('/api/v1/collections/sessions/active')
        .set('Authorization', `Bearer ${centerAOperator.token}`);
      assert.equal(activeSess.status, 200, JSON.stringify(activeSess.body));
      assert.equal(activeSess.body.data.centerId, dairyA.centerAId);

      const intakeRes = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${centerAOperator.token}`)
        .send({
          customerId: farmerA.customerId,
          milkCategory: 'COW',
          netWeight: 12.5,
          fatPercentage: 4.0,
          snfPercentage: 8.5,
          identificationMethod: 'SUPERVISOR_MANUAL',
          idempotencyKey: `iso-pwa-intake-${crypto.randomUUID()}`,
        });
      assert.equal(intakeRes.status, 201, JSON.stringify(intakeRes.body));
    });
  });
});
