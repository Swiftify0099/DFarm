import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';

const { supportHelpdeskService } = await import(
  '../dist/application/services/SupportHelpdeskService.js'
);

async function seedStaffActor(
  tenant,
  {
    role,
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

  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7, 'ACTIVE', NOW(), NOW());`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone, role]
  );
  await tenant.tenantDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE', NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone, role]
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

async function createPublishedRateChart(tenant, adminToken, { title, milkCategory, centerId = null, rate40 = 40 }) {
  const res = await api
    .post('/api/v1/rate-charts/draft')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      title,
      milkCategory,
      pricingMode: 'MANUAL_MATRIX',
      pricingType: 'GRID',
      axesMode: 'FAT_SNF',
      baseRatePerLiter: rate40,
      baseFat: 4.0,
      baseSnf: 8.5,
      minFat: 3.5,
      maxFat: 4.5,
      fatStep: 0.5,
      minSnf: 8.0,
      maxSnf: 9.0,
      snfStep: 0.5,
      effectiveDate: '2026-01-01',
      changeNotes: `${title} seeded for Gate 4.5 remediation test`,
      ...(centerId ? { centerId } : {}),
      cells: [
        { fatPercentage: 4.0, snfPercentage: 8.5, ratePerUnit: rate40 },
        { fatPercentage: 4.5, snfPercentage: 8.5, ratePerUnit: Number((rate40 + 2.5).toFixed(2)) },
      ],
    });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const { chartId, versionId } = res.body.data;

  const subRes = await api
    .post(`/api/v1/rate-charts/${versionId}/submit`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({});
  assert.equal(subRes.status, 200, JSON.stringify(subRes.body));

  const appRes = await api
    .post(`/api/v1/rate-charts/${versionId}/approve`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({});
  assert.equal(appRes.status, 200, JSON.stringify(appRes.body));

  const actRes = await api
    .post(`/api/v1/rate-charts/${chartId}/activate`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ versionId });
  assert.equal(actRes.status, 200, JSON.stringify(actRes.body));

  return { chartId, versionId, title, centerId, rate40 };
}

describe('Phase 4.5 Security Remediation: Rate Charts Center Isolation & Support SLA Read-Only/Scope', () => {
  let dairyA;
  let dairyB;
  let ownerA;
  let revokedRateOwner;
  let revokedSupportOwner;
  let centerManagerA;
  let operatorA;
  let pinnedAdminA;
  let missingCenterMgr;
  let revokedCenterMgr;
  let reportsOnlyStaff;
  let farmerA;
  let farmerB;

  let orgDefaultChart;
  let centerAChart;
  let centerBChart;

  let ticketAId;
  let ticketBId;
  let ticketUnassignedId;
  let ticketANumber;
  let ticketBNumber;

  before(async () => {
    dairyA = await seedIsolatedDairyTenant({
      dairyName: 'Sahyadri Remediation Cooperative',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    dairyB = await seedIsolatedDairyTenant({
      dairyName: 'Rival Telemetry Dairy',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });

    ownerA = await seedStaffActor(dairyA, {
      role: 'DAIRY_OWNER',
      fullName: 'Asha Owner',
      centerIds: [],
    });
    revokedRateOwner = await seedStaffActor(dairyA, {
      role: 'DAIRY_OWNER',
      fullName: 'Revoked Rate Owner',
      centerIds: [],
    });
    revokedSupportOwner = await seedStaffActor(dairyA, {
      role: 'DAIRY_OWNER',
      fullName: 'Revoked Support Owner',
      centerIds: [],
    });
    centerManagerA = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Mahesh Center A Manager',
      centerIds: [dairyA.centerAId],
    });
    operatorA = await seedStaffActor(dairyA, {
      role: 'COLLECTION_OPERATOR',
      fullName: 'Ganesh Center A Operator',
      centerIds: [dairyA.centerAId],
    });
    pinnedAdminA = await seedStaffActor(dairyA, {
      role: 'DAIRY_ADMIN',
      fullName: 'Center A Pinned Admin',
      centerIds: [dairyA.centerAId],
    });
    missingCenterMgr = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Unassigned Manager',
      centerIds: [],
    });
    revokedCenterMgr = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Revoked Manager',
      centerIds: [dairyA.centerAId],
      tokenCenterId: dairyA.centerAId,
    });
    reportsOnlyStaff = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Read Only Report Staff',
      centerIds: [dairyA.centerAId],
    });

    // Revoke center assignments for revokedCenterMgr
    await dairyA.controlDb.query(`DELETE FROM user_center_assignments WHERE user_id = $1;`, [
      revokedCenterMgr.userId,
    ]);
    await dairyA.tenantDb.query(`DELETE FROM user_center_assignments WHERE user_id = $1;`, [
      revokedCenterMgr.userId,
    ]);

    // Revoke ALL rate-chart & collection intake/view aliases for revokedRateOwner via real permissions API
    for (const permKey of [
      'VIEW_RATE_CHARTS',
      'rate_charts:read',
      'rate_charts:manage',
      'CREATE_RATE_CHART',
      'EDIT_RATE_CHART',
      'SUBMIT_RATE_CHART',
      'APPROVE_RATE_CHART',
      'PUBLISH_RATE_CHART',
      'policies:rate_read',
      'collections:view_all',
      'collections:intake',
      'collections:create_milk_intake',
      'collections:sync_offline_batch',
      'collections:read',
    ]) {
      const r = await api
        .post(`/api/v1/staff/${revokedRateOwner.userId}/permissions`)
        .set('Authorization', `Bearer ${ownerA.token}`)
        .send({ permissionKey: permKey, grantType: 'REVOKE', reason: 'Remediation test' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }

    // Revoke support analytics permissions for revokedSupportOwner via real permissions API
    for (const permKey of ['helpdesk:manage', 'reports:dairy_read']) {
      const r = await api
        .post(`/api/v1/staff/${revokedSupportOwner.userId}/permissions`)
        .set('Authorization', `Bearer ${ownerA.token}`)
        .send({ permissionKey: permKey, grantType: 'REVOKE', reason: 'Remediation test' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }

    // Revoke write permission (helpdesk:manage) on reportsOnlyStaff while retaining reports:dairy_read
    const grantReadOnly = await api
      .post(`/api/v1/staff/${reportsOnlyStaff.userId}/permissions`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ permissionKey: 'reports:dairy_read', grantType: 'GRANT', reason: 'Allow read analytics' });
    assert.equal(grantReadOnly.status, 200, JSON.stringify(grantReadOnly.body));
    const revokeWrite = await api
      .post(`/api/v1/staff/${reportsOnlyStaff.userId}/permissions`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ permissionKey: 'helpdesk:manage', grantType: 'REVOKE', reason: 'Enforce read-only' });
    assert.equal(revokeWrite.status, 200, JSON.stringify(revokeWrite.body));

    farmerA = await seedApprovedFarmer(dairyA, {
      farmerCode: 'REM-A1',
      fullName: 'Suresh Farmer A',
      centerId: dairyA.centerAId,
    });
    farmerB = await seedApprovedFarmer(dairyA, {
      farmerCode: 'REM-B1',
      fullName: 'Ramesh Farmer B',
      centerId: dairyA.centerBId,
    });

    orgDefaultChart = await createPublishedRateChart(dairyA, ownerA.token, {
      title: 'Org Default Cow Rate',
      milkCategory: 'COW',
      centerId: null,
      rate40: 39.5,
    });
    centerAChart = await createPublishedRateChart(dairyA, ownerA.token, {
      title: 'Center A Buffalo Rate',
      milkCategory: 'BUFFALO',
      centerId: dairyA.centerAId,
      rate40: 54.0,
    });
    centerBChart = await createPublishedRateChart(dairyA, ownerA.token, {
      title: 'Center B Secret Buffalo Rate',
      milkCategory: 'BUFFALO',
      centerId: dairyA.centerBId,
      rate40: 61.75,
    });

    // Seed overdue support tickets across Center A, Center B, and unassigned (NULL center_id)
    const tARes = await api
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${farmerA.customerToken}`)
      .send({
        category: 'BILLING_PAYMENTS',
        priority: 'CRITICAL',
        subject: 'Center A urgent billing discrepancy',
        description: 'Center A test overdue SLA ticket',
      });
    assert.equal(tARes.status, 201, JSON.stringify(tARes.body));
    ticketAId = tARes.body.data.id;
    ticketANumber = tARes.body.data.ticketNumber;

    const tBRes = await api
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${farmerB.customerToken}`)
      .send({
        category: 'COLLECTION_HARDWARE',
        priority: 'CRITICAL',
        subject: 'Center B analyzer fault',
        description: 'Center B test overdue SLA ticket',
      });
    assert.equal(tBRes.status, 201, JSON.stringify(tBRes.body));
    ticketBId = tBRes.body.data.id;
    ticketBNumber = tBRes.body.data.ticketNumber;

    const tUnassignedRes = await api
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        category: 'GENERAL',
        priority: 'CRITICAL',
        subject: 'Unassigned center org-level ticket',
        description: 'Should never appear to center staff (UNASSGN-999)',
      });
    assert.equal(tUnassignedRes.status, 201, JSON.stringify(tUnassignedRes.body));
    ticketUnassignedId = tUnassignedRes.body.data.id;
    assert.equal(tUnassignedRes.body.data.centerId ?? null, null);

    const pastCreated = new Date(Date.now() - 24 * 3600_000).toISOString();
    const pastRespDue = new Date(Date.now() - 12 * 3600_000).toISOString();
    const pastResDue = new Date(Date.now() - 6 * 3600_000).toISOString();

    await dairyA.tenantDb.query(
      `UPDATE dairy_support_tickets
       SET created_at = $1, sla_response_due_at = $2, sla_resolution_due_at = $3, updated_at = $1
       WHERE id IN ($4, $5, $6);`,
      [pastCreated, pastRespDue, pastResDue, ticketAId, ticketBId, ticketUnassignedId]
    );
    await dairyA.tenantDb.query(
      `UPDATE dairy_support_tickets SET ticket_number = 'UNASSGN-999' WHERE id = $1;`,
      [ticketUnassignedId]
    );
  });

  // =========================================================================
  // Blocker A — Rate Charts Server-Side Center Isolation
  // =========================================================================

  it('A1. Center A staff receives only Org-Default + Center A rate charts (never Center B charts or cells)', async () => {
    for (const staff of [centerManagerA, operatorA, pinnedAdminA]) {
      const res = await api
        .get('/api/v1/rate-charts')
        .set('Authorization', `Bearer ${staff.token}`);
      assert.equal(res.status, 200, `${staff.fullName} failed: ${JSON.stringify(res.body)}`);

      const returnedChartIds = res.body.data.map((r) => r.chartId);
      const returnedVersionIds = res.body.data.map((r) => r.versionId);

      assert.ok(returnedChartIds.includes(orgDefaultChart.chartId), 'Expected Org-Default chart');
      assert.ok(returnedChartIds.includes(centerAChart.chartId), 'Expected Center A chart');
      assert.equal(
        returnedChartIds.includes(centerBChart.chartId),
        false,
        `${staff.fullName} received unauthorized Center B chartId`
      );
      assert.equal(
        returnedVersionIds.includes(centerBChart.versionId),
        false,
        `${staff.fullName} received unauthorized Center B versionId`
      );
      assert.doesNotMatch(JSON.stringify(res.body.data), /61\.75/);
    }
  });

  it('A2. Supplying Center B ID, ALL, *, allCenters=true, invalid UUID, cross-org ID, or missing/revoked center context fails closed', async () => {
    const blockedQueries = [
      `/api/v1/rate-charts?centerId=${dairyA.centerBId}`,
      '/api/v1/rate-charts?centerId=ALL',
      '/api/v1/rate-charts?centerId=*',
      '/api/v1/rate-charts?allCenters=true',
      '/api/v1/rate-charts?centerId=not-a-uuid',
      `/api/v1/rate-charts?centerId=${dairyB.centerAId}`,
    ];
    for (const url of blockedQueries) {
      const res = await api
        .get(url)
        .set('Authorization', `Bearer ${centerManagerA.token}`);
      assert.equal(res.status, 403, `Expected 403 for centerManagerA on ${url}, got ${res.status}`);
    }

    // Header centerId spoof cannot bypass
    const headerSpoof = await api
      .get('/api/v1/rate-charts')
      .set('Authorization', `Bearer ${operatorA.token}`)
      .set('x-center-id', dairyA.centerBId);
    assert.equal(headerSpoof.status, 403);

    // Missing or revoked center context fails closed with 403
    assert.equal(
      (await api.get('/api/v1/rate-charts').set('Authorization', `Bearer ${missingCenterMgr.token}`)).status,
      403
    );
    assert.equal(
      (await api.get('/api/v1/rate-charts').set('Authorization', `Bearer ${revokedCenterMgr.token}`)).status,
      403
    );

    // Farmer denied from staff rate chart list endpoint
    assert.equal(
      (await api.get('/api/v1/rate-charts').set('Authorization', `Bearer ${farmerA.customerToken}`)).status,
      403
    );

    // Cross-dairy access blocked
    assert.equal(
      (
        await api
          .get('/api/v1/rate-charts')
          .set('Authorization', `Bearer ${dairyB.adminToken}`)
          .set('x-dairy-tenant-id', dairyA.orgId)
      ).status,
      403
    );
  });

  it('A3. Rate-chart cells from unauthorized versions are never returned to Center A staff', async () => {
    const allowedDefaultCells = await api
      .get(`/api/v1/rate-charts/versions/${orgDefaultChart.versionId}/cells`)
      .set('Authorization', `Bearer ${centerManagerA.token}`);
    assert.equal(allowedDefaultCells.status, 200);
    assert.ok(allowedDefaultCells.body.data.cells.length >= 2);

    const allowedCenterACells = await api
      .get(`/api/v1/rate-charts/versions/${centerAChart.versionId}/cells`)
      .set('Authorization', `Bearer ${centerManagerA.token}`);
    assert.equal(allowedCenterACells.status, 200);
    assert.equal(allowedCenterACells.body.data.cells[0].ratePerLiter, 54.0);

    // Direct lookup of Center B chart version cells -> 403
    const deniedCenterBCells = await api
      .get(`/api/v1/rate-charts/versions/${centerBChart.versionId}/cells`)
      .set('Authorization', `Bearer ${centerManagerA.token}`);
    assert.equal(deniedCenterBCells.status, 403);
    assert.doesNotMatch(JSON.stringify(deniedCenterBCells.body), /61\.75/);

    // Pinned Admin A also blocked from Center B version cells
    const deniedPinnedCells = await api
      .get(`/api/v1/rate-charts/versions/${centerBChart.versionId}/cells`)
      .set('Authorization', `Bearer ${pinnedAdminA.token}`);
    assert.equal(deniedPinnedCells.status, 403);
  });

  it('A4. Authorized org-wide Owner retains full access; role name alone without effective permission denies', async () => {
    const ownerAll = await api
      .get('/api/v1/rate-charts')
      .set('Authorization', `Bearer ${ownerA.token}`);
    assert.equal(ownerAll.status, 200);
    const chartIds = ownerAll.body.data.map((c) => c.chartId);
    assert.ok(chartIds.includes(orgDefaultChart.chartId));
    assert.ok(chartIds.includes(centerAChart.chartId));
    assert.ok(chartIds.includes(centerBChart.chartId));

    // Owner explicitly filtering valid Center A gets default + Center A only
    const ownerFilteredA = await api
      .get(`/api/v1/rate-charts?centerId=${dairyA.centerAId}`)
      .set('Authorization', `Bearer ${ownerA.token}`);
    assert.equal(ownerFilteredA.status, 200);
    assert.equal(
      ownerFilteredA.body.data.some((c) => c.chartId === centerBChart.chartId),
      false
    );

    // Owner requesting another org's centerId or malformed UUID fails closed
    assert.equal(
      (
        await api
          .get(`/api/v1/rate-charts?centerId=${dairyB.centerAId}`)
          .set('Authorization', `Bearer ${ownerA.token}`)
      ).status,
      403
    );
    assert.equal(
      (
        await api
          .get('/api/v1/rate-charts?centerId=invalid-center-id')
          .set('Authorization', `Bearer ${ownerA.token}`)
      ).status,
      400
    );

    // Owner with revoked rate-read permissions denied (403) — role name does not grant access
    const revokedOwnerRes = await api
      .get('/api/v1/rate-charts')
      .set('Authorization', `Bearer ${revokedRateOwner.token}`);
    assert.equal(revokedOwnerRes.status, 403);
  });

  // =========================================================================
  // Blocker B — Support SLA Analytics Read-Only & Center Isolation
  // =========================================================================

  it('B1. GET /support/reports/sla and /support/analytics perform ZERO DB writes and ZERO notification dispatches', async () => {
    const beforeSnapshot = async () => {
      const breaches = await dairyA.tenantDb.query(
        `SELECT COUNT(*)::int AS cnt FROM dairy_support_sla_breach_events;`
      );
      const history = await dairyA.tenantDb.query(
        `SELECT COUNT(*)::int AS cnt FROM dairy_support_ticket_history;`
      );
      const notifsLog = await dairyA.tenantDb.query(
        `SELECT COUNT(*)::int AS cnt FROM dairy_support_notifications_log;`
      );
      const custNotifs = await dairyA.tenantDb.query(
        `SELECT COUNT(*)::int AS cnt FROM customer_notifications;`
      );
      const slaNotifs = await dairyA.tenantDb.query(
        `SELECT COUNT(*)::int AS cnt FROM dairy_support_notifications_log WHERE event_type IN ('SLA_BREACHED', 'SLA_BREACH_WARNING');`
      );
      const tickets = await dairyA.tenantDb.query(
        `SELECT id, sla_breached_flag, sla_response_breached_at, sla_resolution_breached_at, sla_breach_warning_sent_at, updated_at
         FROM dairy_support_tickets ORDER BY id ASC;`
      );
      return {
        breachesCount: breaches.rows[0].cnt,
        historyCount: history.rows[0].cnt,
        notifsCount: notifsLog.rows[0].cnt + custNotifs.rows[0].cnt,
        slaNotifsCount: slaNotifs.rows[0].cnt,
        tickets: tickets.rows,
      };
    };

    const pre = await beforeSnapshot();
    assert.equal(pre.breachesCount, 0);
    assert.equal(pre.slaNotifsCount, 0);
    assert.ok(pre.tickets.every((t) => t.sla_breached_flag === false && t.sla_response_breached_at === null));

    const repRes = await api
      .get('/api/v1/support/reports/sla')
      .set('Authorization', `Bearer ${ownerA.token}`);
    assert.equal(repRes.status, 200, JSON.stringify(repRes.body));
    // Live in-memory SLA computation still detects overdue open tickets cleanly!
    assert.equal(repRes.body.data.totalTickets, 3);
    assert.ok(repRes.body.data.slaBreachedCount >= 3);

    const analyticsRes = await api
      .get('/api/v1/support/analytics')
      .set('Authorization', `Bearer ${centerManagerA.token}`);
    assert.equal(analyticsRes.status, 200);

    // Direct service invocation also performs zero writes
    const directRes = await supportHelpdeskService.getAnalytics(dairyA.orgId, {
      actor: {
        userId: ownerA.userId,
        role: 'DAIRY_OWNER',
        actorType: 'STAFF',
        fullName: ownerA.fullName,
        centerId: null,
        centerIds: [],
        permissions: ['helpdesk:manage'],
      },
    });
    assert.equal(directRes.totalTickets, 3);

    const post = await beforeSnapshot();
    assert.equal(post.breachesCount, pre.breachesCount, 'GET must not insert breach events');
    assert.equal(post.historyCount, pre.historyCount, 'GET must not insert ticket history');
    assert.equal(post.notifsCount, pre.notifsCount, 'GET must not dispatch notifications');
    assert.equal(post.slaNotifsCount, 0, 'GET must not dispatch SLA notifications');
    assert.deepEqual(post.tickets, pre.tickets, 'GET must not mutate ticket records');
  });

  it('B2. Explicit POST /support/sla/evaluate retains deliberate authorization, blocks center-scoped/read-only staff, and executes safely for Owner', async () => {
    // Center-scoped manager cannot trigger org-wide SLA write path -> 403
    const mgrEval = await api
      .post('/api/v1/support/sla/evaluate')
      .set('Authorization', `Bearer ${centerManagerA.token}`)
      .send({});
    assert.equal(mgrEval.status, 403);

    // Read-only reports:dairy_read staff without helpdesk:manage cannot evaluate -> 403
    const readOnlyEval = await api
      .post('/api/v1/support/sla/evaluate')
      .set('Authorization', `Bearer ${reportsOnlyStaff.token}`)
      .send({});
    assert.equal(readOnlyEval.status, 403);

    // Farmer blocked -> 403
    const farmerEval = await api
      .post('/api/v1/support/sla/evaluate')
      .set('Authorization', `Bearer ${farmerA.customerToken}`)
      .send({});
    assert.equal(farmerEval.status, 403);

    // Owner succeeds and records breach events across Center A, Center B, and unassigned tickets
    const evalOk = await api
      .post('/api/v1/support/sla/evaluate')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({});
    assert.equal(evalOk.status, 200, JSON.stringify(evalOk.body));
    assert.ok(evalOk.body.data.breachesRecorded >= 3);

    // Re-run deduplicates cleanly
    const evalDedupe = await api
      .post('/api/v1/support/sla/evaluate')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({});
    assert.equal(evalDedupe.status, 200);
    assert.equal(evalDedupe.body.data.breachesRecorded, 0);
  });

  it('B3. Center A staff receives ONLY Center A ticket analytics & recentBreaches (never Center B or NULL-center unassigned tickets)', async () => {
    for (const endpoint of ['/api/v1/support/reports/sla', '/api/v1/support/analytics']) {
      for (const actor of [centerManagerA, pinnedAdminA, reportsOnlyStaff]) {
        const res = await api
          .get(endpoint)
          .set('Authorization', `Bearer ${actor.token}`);
        assert.equal(res.status, 200, `${actor.fullName} failed ${endpoint}: ${JSON.stringify(res.body)}`);

        const report = res.body.data;
        assert.equal(report.totalTickets, 1, `${actor.fullName} saw extra tickets: ${JSON.stringify(report.byCenter)}`);
        assert.equal(report.byCenter.length, 1);
        assert.equal(report.byCenter[0].centerId, dairyA.centerAId);

        assert.ok(report.recentBreaches.length >= 1, 'Expected Center A SLA breach events');
        assert.ok(
          report.recentBreaches.every((b) => b.ticketId === ticketAId),
          `Cross-center or unassigned breach leaked to ${actor.fullName}: ${JSON.stringify(report.recentBreaches)}`
        );
        assert.equal(
          report.recentBreaches.some(
            (b) => b.ticketId === ticketBId || b.ticketId === ticketUnassignedId
          ),
          false
        );
        assert.doesNotMatch(JSON.stringify(report), new RegExp(ticketBNumber));
        assert.doesNotMatch(JSON.stringify(report), /UNASSGN-999/);
      }
    }

    // Verify direct service call enforces identical Center A scoping
    const svcReport = await supportHelpdeskService.getAnalytics(dairyA.orgId, {
      actor: {
        userId: centerManagerA.userId,
        role: 'CENTER_MANAGER',
        actorType: 'STAFF',
        fullName: centerManagerA.fullName,
        centerId: dairyA.centerAId,
        centerIds: [dairyA.centerAId],
      },
    });
    assert.equal(svcReport.totalTickets, 1);
    assert.ok(svcReport.recentBreaches.every((b) => b.ticketId === ticketAId));
  });

  it('B4. Center B spoofing, centerId=ALL, *, invalid UUID, missing/revoked center context, missing service actor & revoked perms fail closed', async () => {
    const blockedUrls = [
      `/api/v1/support/reports/sla?centerId=${dairyA.centerBId}`,
      '/api/v1/support/reports/sla?centerId=ALL',
      '/api/v1/support/analytics?centerId=*',
      '/api/v1/support/analytics?allCenters=true',
      `/api/v1/support/reports/sla?centerId=${dairyB.centerAId}`,
    ];
    for (const url of blockedUrls) {
      const res = await api
        .get(url)
        .set('Authorization', `Bearer ${centerManagerA.token}`);
      assert.equal(res.status, 403, `Expected 403 on ${url}, got ${res.status}`);
    }

    // Missing/revoked center context
    assert.equal(
      (await api.get('/api/v1/support/reports/sla').set('Authorization', `Bearer ${missingCenterMgr.token}`)).status,
      403
    );
    assert.equal(
      (await api.get('/api/v1/support/reports/sla').set('Authorization', `Bearer ${revokedCenterMgr.token}`)).status,
      403
    );

    // Invalid UUID fails closed (400 or 403)
    const badUuidRes = await api
      .get('/api/v1/support/reports/sla?centerId=invalid-uuid')
      .set('Authorization', `Bearer ${ownerA.token}`);
    assert.equal(badUuidRes.status, 400);

    // Owner with revoked support permissions fails closed (role label alone insufficient)
    assert.equal(
      (await api.get('/api/v1/support/reports/sla').set('Authorization', `Bearer ${revokedSupportOwner.token}`)).status,
      403
    );

    // Service calls with missing actor or spoofed Center B centerId reject
    await assert.rejects(
      () => supportHelpdeskService.getAnalytics(dairyA.orgId, {}),
      (err) => err?.statusCode === 403
    );
    await assert.rejects(
      () =>
        supportHelpdeskService.getAnalytics(dairyA.orgId, {
          centerId: dairyA.centerBId,
          actor: {
            userId: centerManagerA.userId,
            role: 'CENTER_MANAGER',
            actorType: 'STAFF',
            centerId: dairyA.centerAId,
            centerIds: [dairyA.centerAId],
          },
        }),
      (err) => err?.statusCode === 403
    );
    await assert.rejects(
      () =>
        supportHelpdeskService.getAnalytics(dairyA.orgId, {
          centerId: 'ALL',
          actor: {
            userId: centerManagerA.userId,
            role: 'CENTER_MANAGER',
            actorType: 'STAFF',
            centerId: dairyA.centerAId,
            centerIds: [dairyA.centerAId],
          },
        }),
      (err) => err?.statusCode === 403
    );
  });

  it('B5. Org-wide Owner retains legitimate org analytics and valid center filter; Farmer ticket privacy remains intact', async () => {
    const ownerOrg = await api
      .get('/api/v1/support/reports/sla')
      .set('Authorization', `Bearer ${ownerA.token}`);
    assert.equal(ownerOrg.status, 200);
    assert.equal(ownerOrg.body.data.totalTickets, 3);
    assert.ok(ownerOrg.body.data.recentBreaches.some((b) => b.ticketId === ticketAId));
    assert.ok(ownerOrg.body.data.recentBreaches.some((b) => b.ticketId === ticketBId));

    const ownerCenterB = await api
      .get(`/api/v1/support/reports/sla?centerId=${dairyA.centerBId}`)
      .set('Authorization', `Bearer ${ownerA.token}`);
    assert.equal(ownerCenterB.status, 200);
    assert.equal(ownerCenterB.body.data.totalTickets, 1);
    assert.ok(ownerCenterB.body.data.recentBreaches.every((b) => b.ticketId === ticketBId));
    assert.doesNotMatch(JSON.stringify(ownerCenterB.body.data), new RegExp(ticketANumber));

    // Farmer blocked from analytics/reports
    assert.equal(
      (await api.get('/api/v1/support/reports/sla').set('Authorization', `Bearer ${farmerA.customerToken}`)).status,
      403
    );
    assert.equal(
      (await api.get('/api/v1/support/analytics').set('Authorization', `Bearer ${farmerA.customerToken}`)).status,
      403
    );

    // Farmer own ticket workflow & cross-farmer privacy remain intact
    const fADetail = await api
      .get(`/api/v1/support/tickets/${ticketAId}`)
      .set('Authorization', `Bearer ${farmerA.customerToken}`);
    assert.equal(fADetail.status, 200);
    const fBCrossDetail = await api
      .get(`/api/v1/support/tickets/${ticketAId}`)
      .set('Authorization', `Bearer ${farmerB.customerToken}`);
    assert.equal(fBCrossDetail.status, 403);
  });
});
