import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';

const { supportHelpdeskService } = await import(
  '../dist/application/services/SupportHelpdeskService.js'
);
const { tenantDbManager } = await import(
  '../dist/infrastructure/database/TenantDatabaseManager.js'
);

async function seedStaffActor(
  tenant,
  {
    role,
    fullName,
    centerIds = [],
    tokenCenterId = undefined,
    tokenCenterIds = undefined,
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
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7, 'ACTIVE', NOW(), NOW())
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
    ...(tokenCenterIds !== undefined ? { centerIds: tokenCenterIds } : {}),
    role,
    actorType: 'STAFF',
    fullName,
    phoneNumber: phone,
    ...(permissions ? { permissions } : {}),
  });

  return { userId, role, fullName, phone, centerIds, token };
}

async function seedExtraCenter(tenant, { code, name, status = 'ACTIVE' }) {
  const centerId = crypto.randomUUID();
  const phone = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
  for (const db of [tenant.controlDb, tenant.tenantDb]) {
    await db.query(
      `INSERT INTO dairy_centers (
         id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, '99 Milk Lane', 'Pune', 'Pune', 'Maharashtra', '411001', $5, $6, NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [centerId, tenant.orgId, code, name, phone, status]
    );
  }
  return centerId;
}

describe('Phase 4.5 Final Fix: SupportHelpdeskService Authoritative DB Center Assignment Authority', () => {
  let dairyA;
  let dairyB;
  let inactiveCenterC;
  let suspendedCenterD;

  let primaryAdminUnpinned;
  let ownerPinnedToA;
  let ownerUnpinned;
  let revokedOwner;
  let unpinnedDairyAdmin;
  let pinnedDairyAdmin;
  let centerManagerA;
  let operatorA;
  let unassignedManager;

  let farmerA;
  let farmerB;

  let ticketAId;
  let ticketBId;
  let ticketUnassignedId;

  before(async () => {
    dairyA = await seedIsolatedDairyTenant({
      dairyName: 'Sahyadri Assignment Authority Dairy',
      adminRole: 'DAIRY_OWNER',
    });
    dairyB = await seedIsolatedDairyTenant({
      dairyName: 'Rival Cross-Org Dairy',
      adminRole: 'DAIRY_OWNER',
    });

    inactiveCenterC = await seedExtraCenter(dairyA, {
      code: 'CTR-INACT',
      name: 'Inactive Center C',
      status: 'INACTIVE',
    });
    suspendedCenterD = await seedExtraCenter(dairyA, {
      code: 'CTR-SUSP',
      name: 'Suspended Center D',
      status: 'SUSPENDED',
    });

    primaryAdminUnpinned = await seedStaffActor(dairyA, {
      role: 'PRIMARY_DAIRY_ADMIN',
      fullName: 'Priya Primary Admin',
      centerIds: [],
    });
    ownerPinnedToA = await seedStaffActor(dairyA, {
      role: 'DAIRY_OWNER',
      fullName: 'Vikram Pinned-Row Owner',
      centerIds: [dairyA.centerAId],
      tokenCenterId: dairyA.centerAId,
    });
    ownerUnpinned = await seedStaffActor(dairyA, {
      role: 'DAIRY_OWNER',
      fullName: 'Asha Unpinned Owner',
      centerIds: [],
    });
    revokedOwner = await seedStaffActor(dairyA, {
      role: 'DAIRY_OWNER',
      fullName: 'Revoked Perm Owner',
      centerIds: [],
    });
    unpinnedDairyAdmin = await seedStaffActor(dairyA, {
      role: 'DAIRY_ADMIN',
      fullName: 'Unpinned Dairy Admin',
      centerIds: [],
    });
    pinnedDairyAdmin = await seedStaffActor(dairyA, {
      role: 'DAIRY_ADMIN',
      fullName: 'Pinned Center A Admin',
      centerIds: [dairyA.centerAId],
    });
    centerManagerA = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Mahesh Center A Mgr',
      centerIds: [dairyA.centerAId],
    });
    operatorA = await seedStaffActor(dairyA, {
      role: 'COLLECTION_OPERATOR',
      fullName: 'Ganesh Center A Operator',
      centerIds: [dairyA.centerAId],
    });
    unassignedManager = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Unassigned Center Mgr',
      centerIds: [],
    });

    for (const permKey of ['helpdesk:manage', 'reports:dairy_read']) {
      const r = await api
        .post(`/api/v1/staff/${revokedOwner.userId}/permissions`)
        .set('Authorization', `Bearer ${ownerUnpinned.token}`)
        .send({ permissionKey: permKey, grantType: 'REVOKE', reason: 'Verify effective permission gate' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }

    farmerA = await seedApprovedFarmer(dairyA, {
      farmerCode: 'AUTH-A1',
      fullName: 'Suresh Farmer A',
      centerId: dairyA.centerAId,
    });
    farmerB = await seedApprovedFarmer(dairyA, {
      farmerCode: 'AUTH-B1',
      fullName: 'Ramesh Farmer B',
      centerId: dairyA.centerBId,
    });

    const tARes = await api
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${farmerA.customerToken}`)
      .send({
        category: 'BILLING_PAYMENTS',
        priority: 'HIGH',
        subject: 'Center A ticket for assignment authority',
        description: 'Belongs strictly to Center A',
      });
    assert.equal(tARes.status, 201, JSON.stringify(tARes.body));
    ticketAId = tARes.body.data.id;

    const tBRes = await api
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${farmerB.customerToken}`)
      .send({
        category: 'COLLECTION_HARDWARE',
        priority: 'CRITICAL',
        subject: 'Center B secret ticket',
        description: 'Belongs strictly to Center B',
      });
    assert.equal(tBRes.status, 201, JSON.stringify(tBRes.body));
    ticketBId = tBRes.body.data.id;

    const tUnRes = await api
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${ownerUnpinned.token}`)
      .send({
        category: 'GENERAL',
        priority: 'MEDIUM',
        subject: 'Org-wide unassigned ticket',
        description: 'Has center_id = NULL',
      });
    assert.equal(tUnRes.status, 201, JSON.stringify(tUnRes.body));
    ticketUnassignedId = tUnRes.body.data.id;
    assert.equal(tUnRes.body.data.centerId ?? null, null);
  });

  it('1. Valid active Center A DB assignment allows Center A access across routes and service', async () => {
    const slaRes = await api
      .get('/api/v1/support/reports/sla')
      .set('Authorization', `Bearer ${centerManagerA.token}`);
    assert.equal(slaRes.status, 200, JSON.stringify(slaRes.body));
    assert.equal(slaRes.body.data.totalTickets, 1);
    assert.equal(slaRes.body.data.byCenter.length, 1);
    assert.equal(slaRes.body.data.byCenter[0].centerId, dairyA.centerAId);

    const tktListRes = await api
      .get('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${operatorA.token}`);
    assert.equal(tktListRes.status, 200);
    assert.ok(tktListRes.body.data.some((t) => t.id === ticketAId));
    assert.equal(tktListRes.body.data.some((t) => t.id === ticketBId), false);

    const svcAnalytics = await supportHelpdeskService.getAnalytics(dairyA.orgId, {
      actor: {
        userId: centerManagerA.userId,
        role: 'CENTER_MANAGER',
        actorType: 'STAFF',
        fullName: centerManagerA.fullName,
        centerId: dairyA.centerAId,
        centerIds: [dairyA.centerAId],
      },
    });
    assert.equal(svcAnalytics.totalTickets, 1);
    assert.equal(svcAnalytics.byCenter[0].centerId, dairyA.centerAId);
  });

  it('2. DB assignment is Center A while actor.centerIds also contains Center B: Center B is NEVER authorized', async () => {
    const spoofedActor = {
      userId: centerManagerA.userId,
      role: 'CENTER_MANAGER',
      actorType: 'STAFF',
      fullName: centerManagerA.fullName,
      centerId: dairyA.centerAId,
      centerIds: [dairyA.centerAId, dairyA.centerBId],
    };

    const analyticsA = await supportHelpdeskService.getAnalytics(dairyA.orgId, {
      actor: spoofedActor,
    });
    assert.equal(analyticsA.totalTickets, 1);
    assert.equal(analyticsA.byCenter.length, 1);
    assert.equal(analyticsA.byCenter[0].centerId, dairyA.centerAId);

    await assert.rejects(
      () =>
        supportHelpdeskService.getAnalytics(dairyA.orgId, {
          centerId: dairyA.centerBId,
          actor: spoofedActor,
        }),
      (err) => err?.statusCode === 403
    );

    const tickets = await supportHelpdeskService.listTickets(dairyA.orgId, {
      actor: spoofedActor,
    });
    assert.ok(tickets.some((t) => t.id === ticketAId));
    assert.equal(tickets.some((t) => t.id === ticketBId), false);

    await assert.rejects(
      () =>
        supportHelpdeskService.listTickets(dairyA.orgId, {
          centerId: dairyA.centerBId,
          actor: spoofedActor,
        }),
      (err) => err?.statusCode === 403
    );

    await assert.rejects(
      () =>
        supportHelpdeskService.getTicketDetail(
          dairyA.orgId,
          ticketBId,
          false,
          spoofedActor.userId,
          spoofedActor
        ),
      (err) => err?.statusCode === 403
    );

    await assert.rejects(
      () =>
        supportHelpdeskService.createTicket(dairyA.orgId, spoofedActor, {
          centerId: dairyA.centerBId,
          category: 'GENERAL',
          priority: 'LOW',
          subject: 'Spoofed Center B ticket',
          description: 'Must be blocked',
        }),
      (err) => err?.statusCode === 403
    );

    // JWT signed with extra centerIds claim [centerA, centerB] also cannot access Center B over HTTP
    const multiClaimJwt = tokenService.signToken({
      userId: centerManagerA.userId,
      organizationId: dairyA.orgId,
      centerId: dairyA.centerAId,
      centerIds: [dairyA.centerAId, dairyA.centerBId],
      role: 'CENTER_MANAGER',
      actorType: 'STAFF',
      fullName: centerManagerA.fullName,
      phoneNumber: centerManagerA.phone,
    });
    const httpDeniedB = await api
      .get(`/api/v1/support/reports/sla?centerId=${dairyA.centerBId}`)
      .set('Authorization', `Bearer ${multiClaimJwt}`);
    assert.equal(httpDeniedB.status, 403);
  });

  it('3. DB returns zero active assignments while JWT actor.centerIds contains Center A: JWT never grants Center A access', async () => {
    // Center-scoped role with 0 DB assignments and stale actor.centerIds: [centerA]
    const unassignedWithStaleClaim = {
      userId: unassignedManager.userId,
      role: 'CENTER_MANAGER',
      actorType: 'STAFF',
      fullName: unassignedManager.fullName,
      centerId: null,
      centerIds: [dairyA.centerAId],
    };

    await assert.rejects(
      () => supportHelpdeskService.getAnalytics(dairyA.orgId, { actor: unassignedWithStaleClaim }),
      (err) => err?.statusCode === 403
    );
    await assert.rejects(
      () =>
        supportHelpdeskService.getAnalytics(dairyA.orgId, {
          centerId: dairyA.centerAId,
          actor: unassignedWithStaleClaim,
        }),
      (err) => err?.statusCode === 403
    );
    await assert.rejects(
      () => supportHelpdeskService.listTickets(dairyA.orgId, { actor: unassignedWithStaleClaim }),
      (err) => err?.statusCode === 403
    );
    await assert.rejects(
      () =>
        supportHelpdeskService.getTicketDetail(
          dairyA.orgId,
          ticketAId,
          false,
          unassignedWithStaleClaim.userId,
          unassignedWithStaleClaim
        ),
      (err) => err?.statusCode === 403
    );
    await assert.rejects(
      () =>
        supportHelpdeskService.createTicket(dairyA.orgId, unassignedWithStaleClaim, {
          centerId: dairyA.centerAId,
          category: 'GENERAL',
          priority: 'LOW',
          subject: 'Stale centerIds ticket',
          description: 'Must fail closed',
        }),
      (err) => err?.statusCode === 403
    );

    // DAIRY_ADMIN with 0 DB assignments and stale actor.centerIds: [centerA] must ALSO fail closed (never escalated to org-wide!)
    const adminWithStaleClaim = {
      userId: unpinnedDairyAdmin.userId,
      role: 'DAIRY_ADMIN',
      actorType: 'STAFF',
      fullName: unpinnedDairyAdmin.fullName,
      centerId: null,
      centerIds: [dairyA.centerAId],
    };
    await assert.rejects(
      () => supportHelpdeskService.getAnalytics(dairyA.orgId, { actor: adminWithStaleClaim }),
      (err) => err?.statusCode === 403
    );
  });

  it('4. A center-scoped role with no active DB assignment fails closed across analytics and ticket methods', async () => {
    const emptyActor = {
      userId: unassignedManager.userId,
      role: 'CENTER_MANAGER',
      actorType: 'STAFF',
      fullName: unassignedManager.fullName,
      centerId: null,
      centerIds: [],
    };

    await assert.rejects(
      () => supportHelpdeskService.getAnalytics(dairyA.orgId, { actor: emptyActor }),
      (err) => err?.statusCode === 403
    );
    await assert.rejects(
      () => supportHelpdeskService.listTickets(dairyA.orgId, { actor: emptyActor }),
      (err) => err?.statusCode === 403
    );
    await assert.rejects(
      () =>
        supportHelpdeskService.getTicketDetail(
          dairyA.orgId,
          ticketAId,
          false,
          emptyActor.userId,
          emptyActor
        ),
      (err) => err?.statusCode === 403
    );
    await assert.rejects(
      () =>
        supportHelpdeskService.getTicketDetail(
          dairyA.orgId,
          ticketUnassignedId,
          false,
          emptyActor.userId,
          emptyActor
        ),
      (err) => err?.statusCode === 403
    );
    await assert.rejects(
      () =>
        supportHelpdeskService.createTicket(dairyA.orgId, emptyActor, {
          category: 'GENERAL',
          priority: 'LOW',
          subject: 'Unassigned staff ticket',
          description: 'Must fail closed',
        }),
      (err) => err?.statusCode === 403
    );

    assert.equal(
      (await api.get('/api/v1/support/reports/sla').set('Authorization', `Bearer ${unassignedManager.token}`)).status,
      403
    );
    assert.equal(
      (await api.get('/api/v1/support/analytics').set('Authorization', `Bearer ${unassignedManager.token}`)).status,
      403
    );
    assert.equal(
      (await api.get('/api/v1/support/tickets').set('Authorization', `Bearer ${unassignedManager.token}`)).status,
      403
    );
  });

  it('5. A stale session actor.centerId with no matching active DB assignment is rejected', async () => {
    // 5a: Unassigned CENTER_MANAGER claiming session centerId = Center A
    await assert.rejects(
      () =>
        supportHelpdeskService.getAnalytics(dairyA.orgId, {
          actor: {
            userId: unassignedManager.userId,
            role: 'CENTER_MANAGER',
            actorType: 'STAFF',
            centerId: dairyA.centerAId,
            centerIds: [],
          },
        }),
      (err) => err?.statusCode === 403
    );

    // 5b: Center A manager claiming session centerId = Center B
    await assert.rejects(
      () =>
        supportHelpdeskService.listTickets(dairyA.orgId, {
          actor: {
            userId: centerManagerA.userId,
            role: 'CENTER_MANAGER',
            actorType: 'STAFF',
            centerId: dairyA.centerBId,
            centerIds: [dairyA.centerAId],
          },
        }),
      (err) => err?.statusCode === 403
    );

    // 5c: DAIRY_ADMIN with 0 DB rows claiming stale session centerId = Center A must be rejected (never org-wide!)
    await assert.rejects(
      () =>
        supportHelpdeskService.getAnalytics(dairyA.orgId, {
          actor: {
            userId: unpinnedDairyAdmin.userId,
            role: 'DAIRY_ADMIN',
            actorType: 'STAFF',
            centerId: dairyA.centerAId,
            centerIds: [],
          },
        }),
      (err) => err?.statusCode === 403
    );

    // 5d: Revoking DB assignment after JWT issuance rejects subsequent HTTP calls with 403
    const tempRevoked = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Temporarily Assigned Mgr',
      centerIds: [dairyA.centerAId],
      tokenCenterId: dairyA.centerAId,
    });
    await dairyA.controlDb.query(`DELETE FROM user_center_assignments WHERE user_id = $1;`, [
      tempRevoked.userId,
    ]);
    await dairyA.tenantDb.query(`DELETE FROM user_center_assignments WHERE user_id = $1;`, [
      tempRevoked.userId,
    ]);
    const postRevokeSla = await api
      .get('/api/v1/support/reports/sla')
      .set('Authorization', `Bearer ${tempRevoked.token}`);
    assert.equal(postRevokeSla.status, 403);
    const postRevokeTickets = await api
      .get('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${tempRevoked.token}`);
    assert.equal(postRevokeTickets.status, 403);
  });

  it('6. An assignment referencing a deleted/orphaned center is rejected (dc.id IS NULL never treated as valid)', async () => {
    const orphanMgr = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Orphaned Center Manager',
      centerIds: [],
    });
    const deletedCenterId = crypto.randomUUID();

    // Verify with an isolated tenant DB wrapper where user_center_assignments returns an orphaned center_id
    // that has no matching row in dairy_centers (simulating orphaned assignment without FK cascade).
    const origGetStrict = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);
    tenantDbManager.getStrictTenantDb = async (orgId) => {
      const realDb = await origGetStrict(orgId);
      if (orgId !== dairyA.orgId) return realDb;
      return {
        query: realDb.query.bind(realDb),
        withTransaction: async (cb) =>
          realDb.withTransaction(async (tx) => {
            const origTxQuery = tx.query.bind(tx);
            const wrappedTx = new Proxy(tx, {
              get(target, prop) {
                if (prop === 'query') {
                  return async (sql, params) => {
                    if (
                      typeof sql === 'string' &&
                      /FROM\s+user_center_assignments/i.test(sql)
                    ) {
                      // Ensure INNER JOIN dairy_centers is actually present in SQL!
                      assert.match(sql, /INNER\s+JOIN\s+dairy_centers/i);
                      assert.doesNotMatch(sql, /LEFT\s+JOIN\s+dairy_centers/i);
                      assert.doesNotMatch(sql, /dc\.id\s+IS\s+NULL/i);
                      // Emulate PostgreSQL INNER JOIN result when uca points to a non-existent center -> 0 rows
                      const fakeCentersTable = [];
                      const ucaRow = { user_id: orphanMgr.userId, center_id: deletedCenterId };
                      const joined = fakeCentersTable.filter((dc) => dc.id === ucaRow.center_id);
                      return { rows: joined, rowCount: joined.length };
                    }
                    return origTxQuery(sql, params);
                  };
                }
                const val = Reflect.get(target, prop, target);
                return typeof val === 'function' ? val.bind(target) : val;
              },
            });
            return cb(wrappedTx);
          }),
      };
    };

    try {
      await assert.rejects(
        () =>
          supportHelpdeskService.getAnalytics(dairyA.orgId, {
            actor: {
              userId: orphanMgr.userId,
              role: 'CENTER_MANAGER',
              actorType: 'STAFF',
              centerId: deletedCenterId,
              centerIds: [deletedCenterId],
            },
          }),
        (err) => err?.statusCode === 403
      );
      await assert.rejects(
        () =>
          supportHelpdeskService.listTickets(dairyA.orgId, {
            actor: {
              userId: orphanMgr.userId,
              role: 'CENTER_MANAGER',
              actorType: 'STAFF',
              centerId: null,
              centerIds: [deletedCenterId],
            },
          }),
        (err) => err?.statusCode === 403
      );
    } finally {
      tenantDbManager.getStrictTenantDb = origGetStrict;
    }
  });

  it('7. An assignment to an inactive or suspended center is rejected', async () => {
    const inactiveMgr = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Inactive Center Manager',
      centerIds: [inactiveCenterC],
      tokenCenterId: inactiveCenterC,
    });
    const suspendedMgr = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Suspended Center Manager',
      centerIds: [suspendedCenterD],
      tokenCenterId: suspendedCenterD,
    });
    const inactiveAdmin = await seedStaffActor(dairyA, {
      role: 'DAIRY_ADMIN',
      fullName: 'Inactive Center Admin',
      centerIds: [inactiveCenterC],
      tokenCenterId: inactiveCenterC,
    });

    for (const actor of [inactiveMgr, suspendedMgr, inactiveAdmin]) {
      await assert.rejects(
        () =>
          supportHelpdeskService.getAnalytics(dairyA.orgId, {
            actor: {
              userId: actor.userId,
              role: actor.role,
              actorType: 'STAFF',
              centerId: actor.centerIds[0],
              centerIds: actor.centerIds,
            },
          }),
        (err) => err?.statusCode === 403
      );
      await assert.rejects(
        () =>
          supportHelpdeskService.listTickets(dairyA.orgId, {
            actor: {
              userId: actor.userId,
              role: actor.role,
              actorType: 'STAFF',
              centerId: null,
              centerIds: actor.centerIds,
            },
          }),
        (err) => err?.statusCode === 403
      );
    }

    // Staff assigned to Active Center A + Inactive Center C gets Center A ONLY (Center C rejected!)
    const mixedMgr = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Mixed Active+Inactive Mgr',
      centerIds: [dairyA.centerAId, inactiveCenterC],
      tokenCenterId: dairyA.centerAId,
    });
    const okCenterA = await supportHelpdeskService.getAnalytics(dairyA.orgId, {
      centerId: dairyA.centerAId,
      actor: {
        userId: mixedMgr.userId,
        role: 'CENTER_MANAGER',
        actorType: 'STAFF',
        centerId: dairyA.centerAId,
        centerIds: [dairyA.centerAId, inactiveCenterC],
      },
    });
    assert.equal(okCenterA.totalTickets, 1);

    await assert.rejects(
      () =>
        supportHelpdeskService.getAnalytics(dairyA.orgId, {
          centerId: inactiveCenterC,
          actor: {
            userId: mixedMgr.userId,
            role: 'CENTER_MANAGER',
            actorType: 'STAFF',
            centerId: dairyA.centerAId,
            centerIds: [dairyA.centerAId, inactiveCenterC],
          },
        }),
      (err) => err?.statusCode === 403
    );
  });

  it('8. An assignment belonging to another organization is rejected', async () => {
    const crossOrgMgr = await seedStaffActor(dairyA, {
      role: 'CENTER_MANAGER',
      fullName: 'Cross Org Assigned Mgr',
      centerIds: [],
    });

    // Seed Dairy B org + active Dairy B center inside Dairy A's tenantDb and assign crossOrgMgr to it
    await dairyA.tenantDb.query(
      `INSERT INTO organizations (id, name, code, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'ACTIVE', NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [dairyB.orgId, dairyB.dairyName, dairyB.dairyCode]
    );
    await dairyA.tenantDb.query(
      `INSERT INTO dairy_centers (
         id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status, created_at, updated_at
       ) VALUES ($1, $2, 'CTR-FOREIGN', 'Foreign Dairy B Center', '1 Foreign Rd', 'Satara', 'Satara', 'Maharashtra', '415001', '+919800000001', 'ACTIVE', NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [dairyB.centerAId, dairyB.orgId]
    );
    await dairyA.tenantDb.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
       VALUES ($1, $2, $3, TRUE, NOW())
       ON CONFLICT (user_id, center_id) DO NOTHING;`,
      [crypto.randomUUID(), crossOrgMgr.userId, dairyB.centerAId]
    );

    await assert.rejects(
      () =>
        supportHelpdeskService.getAnalytics(dairyA.orgId, {
          actor: {
            userId: crossOrgMgr.userId,
            role: 'CENTER_MANAGER',
            actorType: 'STAFF',
            centerId: dairyB.centerAId,
            centerIds: [dairyB.centerAId],
          },
        }),
      (err) => err?.statusCode === 403
    );
    await assert.rejects(
      () =>
        supportHelpdeskService.listTickets(dairyA.orgId, {
          actor: {
            userId: crossOrgMgr.userId,
            role: 'CENTER_MANAGER',
            actorType: 'STAFF',
            centerId: null,
            centerIds: [dairyB.centerAId],
          },
        }),
      (err) => err?.statusCode === 403
    );

    // Cross-org DAIRY_ADMIN with assignment to foreign center also fails closed
    const crossOrgAdmin = await seedStaffActor(dairyA, {
      role: 'DAIRY_ADMIN',
      fullName: 'Cross Org Admin',
      centerIds: [],
    });
    await dairyA.tenantDb.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
       VALUES ($1, $2, $3, TRUE, NOW())
       ON CONFLICT (user_id, center_id) DO NOTHING;`,
      [crypto.randomUUID(), crossOrgAdmin.userId, dairyB.centerAId]
    );
    await assert.rejects(
      () =>
        supportHelpdeskService.getAnalytics(dairyA.orgId, {
          actor: {
            userId: crossOrgAdmin.userId,
            role: 'DAIRY_ADMIN',
            actorType: 'STAFF',
            centerId: null,
            centerIds: [dairyB.centerAId],
          },
        }),
      (err) => err?.statusCode === 403
    );
  });

  it('9. Database/schema query failure on assignment lookup fails closed (no JWT fallback, no org-wide promotion)', async () => {
    const failureModes = [
      Object.assign(new Error('column "status" of relation "dairy_centers" does not exist'), {
        code: '42703',
      }),
      Object.assign(new Error('relation "user_center_assignments" does not exist'), {
        code: '42P01',
      }),
      Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), {
        code: 'ECONNREFUSED',
      }),
    ];

    const origGetStrict = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);

    for (const simulatedErr of failureModes) {
      tenantDbManager.getStrictTenantDb = async (orgId) => {
        const realDb = await origGetStrict(orgId);
        if (orgId !== dairyA.orgId) return realDb;
        return {
          query: realDb.query.bind(realDb),
          withTransaction: async (cb) =>
            realDb.withTransaction(async (tx) => {
              const origTxQuery = tx.query.bind(tx);
              const wrappedTx = new Proxy(tx, {
                get(target, prop) {
                  if (prop === 'query') {
                    return async (sql, params) => {
                      if (
                        typeof sql === 'string' &&
                        /FROM\s+user_center_assignments/i.test(sql)
                      ) {
                        throw simulatedErr;
                      }
                      return origTxQuery(sql, params);
                    };
                  }
                  const val = Reflect.get(target, prop, target);
                  return typeof val === 'function' ? val.bind(target) : val;
                },
              });
              return cb(wrappedTx);
            }),
        };
      };

      try {
        // Center-scoped role with JWT centerIds MUST NOT fall back to JWT
        await assert.rejects(
          () =>
            supportHelpdeskService.getAnalytics(dairyA.orgId, {
              actor: {
                userId: centerManagerA.userId,
                role: 'CENTER_MANAGER',
                actorType: 'STAFF',
                centerId: dairyA.centerAId,
                centerIds: [dairyA.centerAId],
              },
            }),
          (err) => {
            assert.equal(err?.statusCode, 503);
            assert.equal(err?.code, 'CENTER_ASSIGNMENT_VERIFICATION_FAILED');
            assert.doesNotMatch(err?.message || '', /user_center_assignments|dairy_centers|ECONNREFUSED/i);
            return true;
          }
        );

        // Conditional org-wide DAIRY_ADMIN MUST NOT be converted into unpinned org-wide session on DB error
        await assert.rejects(
          () =>
            supportHelpdeskService.getAnalytics(dairyA.orgId, {
              actor: {
                userId: unpinnedDairyAdmin.userId,
                role: 'DAIRY_ADMIN',
                actorType: 'STAFF',
                centerId: null,
                centerIds: [],
              },
            }),
          (err) => err?.statusCode === 503 && err?.code === 'CENTER_ASSIGNMENT_VERIFICATION_FAILED'
        );

        // Even DAIRY_OWNER fails closed when verification query errors
        await assert.rejects(
          () =>
            supportHelpdeskService.listTickets(dairyA.orgId, {
              actor: {
                userId: ownerUnpinned.userId,
                role: 'DAIRY_OWNER',
                actorType: 'STAFF',
                centerId: null,
                centerIds: [],
              },
            }),
          (err) => err?.statusCode === 503 && err?.code === 'CENTER_ASSIGNMENT_VERIFICATION_FAILED'
        );

        // HTTP endpoint propagates safe 503 without leaking internal DB/SQL details
        const httpErrRes = await api
          .get('/api/v1/support/reports/sla')
          .set('Authorization', `Bearer ${centerManagerA.token}`);
        assert.equal(httpErrRes.status, 503);
        assert.doesNotMatch(JSON.stringify(httpErrRes.body), /user_center_assignments|dairy_centers|ECONNREFUSED/i);
      } finally {
        tenantDbManager.getStrictTenantDb = origGetStrict;
      }
    }
  });

  it('10. Legitimate PRIMARY_DAIRY_ADMIN and DAIRY_OWNER org-wide behavior & effective permission enforcement remain intact', async () => {
    for (const orgActor of [primaryAdminUnpinned, ownerUnpinned, ownerPinnedToA]) {
      const repRes = await api
        .get('/api/v1/support/reports/sla')
        .set('Authorization', `Bearer ${orgActor.token}`);
      assert.equal(repRes.status, 200, `${orgActor.fullName} failed: ${JSON.stringify(repRes.body)}`);
      assert.equal(repRes.body.data.totalTickets, 3);

      const bOnlyRes = await api
        .get(`/api/v1/support/reports/sla?centerId=${dairyA.centerBId}`)
        .set('Authorization', `Bearer ${orgActor.token}`);
      assert.equal(bOnlyRes.status, 200);
      assert.equal(bOnlyRes.body.data.totalTickets, 1);

      const listRes = await api
        .get('/api/v1/support/tickets')
        .set('Authorization', `Bearer ${orgActor.token}`);
      assert.equal(listRes.status, 200);
      assert.ok(listRes.body.data.some((t) => t.id === ticketAId));
      assert.ok(listRes.body.data.some((t) => t.id === ticketBId));
      assert.ok(listRes.body.data.some((t) => t.id === ticketUnassignedId));
    }

    const evalRes = await api
      .post('/api/v1/support/sla/evaluate')
      .set('Authorization', `Bearer ${primaryAdminUnpinned.token}`)
      .send({ nowIso: new Date(Date.now() + 48 * 3600_000).toISOString() });
    assert.equal(evalRes.status, 200);

    // Owner with revoked support permissions still denied 403
    const deniedOwnerRes = await api
      .get('/api/v1/support/reports/sla')
      .set('Authorization', `Bearer ${revokedOwner.token}`);
    assert.equal(deniedOwnerRes.status, 403);
  });

  it('11. Legitimately unpinned DAIRY_ADMIN remains org-wide while pinned DAIRY_ADMIN stays strictly center-scoped', async () => {
    const unpinnedSla = await api
      .get('/api/v1/support/reports/sla')
      .set('Authorization', `Bearer ${unpinnedDairyAdmin.token}`);
    assert.equal(unpinnedSla.status, 200, JSON.stringify(unpinnedSla.body));
    assert.equal(unpinnedSla.body.data.totalTickets, 3);

    const unpinnedTickets = await api
      .get('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${unpinnedDairyAdmin.token}`);
    assert.equal(unpinnedTickets.status, 200);
    assert.ok(unpinnedTickets.body.data.some((t) => t.id === ticketAId));
    assert.ok(unpinnedTickets.body.data.some((t) => t.id === ticketBId));

    const unpinnedEval = await api
      .post('/api/v1/support/sla/evaluate')
      .set('Authorization', `Bearer ${unpinnedDairyAdmin.token}`)
      .send({});
    assert.equal(unpinnedEval.status, 200);

    // Pinned DAIRY_ADMIN sees ONLY Center A and cannot run org-wide SLA evaluate
    const pinnedSla = await api
      .get('/api/v1/support/reports/sla')
      .set('Authorization', `Bearer ${pinnedDairyAdmin.token}`);
    assert.equal(pinnedSla.status, 200);
    assert.equal(pinnedSla.body.data.totalTickets, 1);
    assert.equal(pinnedSla.body.data.byCenter[0].centerId, dairyA.centerAId);

    const pinnedDeniedB = await api
      .get(`/api/v1/support/reports/sla?centerId=${dairyA.centerBId}`)
      .set('Authorization', `Bearer ${pinnedDairyAdmin.token}`);
    assert.equal(pinnedDeniedB.status, 403);

    const pinnedEvalDenied = await api
      .post('/api/v1/support/sla/evaluate')
      .set('Authorization', `Bearer ${pinnedDairyAdmin.token}`)
      .send({});
    assert.equal(pinnedEvalDenied.status, 403);
  });

  it('12. GET /support/reports/sla & /support/analytics remain strictly read-only with center-scoped recentBreaches', async () => {
    const beforeLogCount = (
      await dairyA.tenantDb.query(`SELECT COUNT(*)::int AS cnt FROM dairy_support_notifications_log;`)
    ).rows[0].cnt;
    const beforeBreachCount = (
      await dairyA.tenantDb.query(`SELECT COUNT(*)::int AS cnt FROM dairy_support_sla_breach_events;`)
    ).rows[0].cnt;

    const mgrSla = await api
      .get('/api/v1/support/reports/sla')
      .set('Authorization', `Bearer ${centerManagerA.token}`);
    assert.equal(mgrSla.status, 200);
    assert.equal(mgrSla.body.data.totalTickets, 1);
    assert.ok(mgrSla.body.data.recentBreaches.length >= 1);
    assert.ok(mgrSla.body.data.recentBreaches.every((b) => b.ticketId === ticketAId));

    const afterLogCount = (
      await dairyA.tenantDb.query(`SELECT COUNT(*)::int AS cnt FROM dairy_support_notifications_log;`)
    ).rows[0].cnt;
    const afterBreachCount = (
      await dairyA.tenantDb.query(`SELECT COUNT(*)::int AS cnt FROM dairy_support_sla_breach_events;`)
    ).rows[0].cnt;
    assert.equal(afterLogCount, beforeLogCount);
    assert.equal(afterBreachCount, beforeBreachCount);
  });
});
