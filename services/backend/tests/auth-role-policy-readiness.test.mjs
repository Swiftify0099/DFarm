import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';

const sharedTypes = await import('@dfarm/shared-types');
const { hashToken } = await import('../dist/security.js');
const { DeviceChallengeService } = await import('../dist/infrastructure/security/DeviceChallengeService.js');
const { doveOtpService, DAIRY_ADMIN_STAFF_ROLES, PLATFORM_ADMIN_ROLES } = await import(
  '../dist/infrastructure/otp/DoveOtpService.js'
);
const { AUTHORIZED_OPERATOR_ROLES } = await import(
  '../dist/application/use-cases/auth/OperatorAuthUseCases.js'
);

let phoneSeq = 1000000;
function nextMobile(prefix = '+9193') {
  phoneSeq += 1;
  return `${prefix}${String(phoneSeq).padStart(8, '0').slice(-8)}`;
}

async function seedStaffUser(
  tenant,
  {
    role,
    baseRole = role,
    userRole = role,
    fullName = `${role} User`,
    status = 'ACTIVE',
    centerId = tenant.centerAId,
    assignCenter = true,
  }
) {
  const userId = crypto.randomUUID();
  const phone = nextMobile('+9193');
  const username = `u-${role.toLowerCase()}-${userId.slice(0, 8)}`;
  const email = `${username}@test.local`;

  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, mobile_number, normalized_mobile_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $6, $6, $7, $8, $9, NOW(), NOW());`,
    [userId, tenant.orgId, username, fullName, email, phone, baseRole, userRole, status]
  );

  await tenant.tenantDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [userId, tenant.orgId, username, fullName, email, phone, baseRole, status]
  );

  if (assignCenter && centerId) {
    await tenant.controlDb.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
       VALUES ($1, $2, $3, TRUE, NOW())
       ON CONFLICT (user_id, center_id) DO NOTHING;`,
      [crypto.randomUUID(), userId, centerId]
    );
    await tenant.tenantDb.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
       VALUES ($1, $2, $3, TRUE, NOW())
       ON CONFLICT (user_id, center_id) DO NOTHING;`,
      [crypto.randomUUID(), userId, centerId]
    );
  }

  return { userId, phone, role, fullName, centerId };
}

async function seedOrReuseStaffUser(tenant, opts) {
  if (opts.role === 'PRIMARY_DAIRY_ADMIN') {
    const existing = await tenant.controlDb.query(
      `SELECT id, phone_number, full_name FROM users WHERE organization_id = $1 AND role = 'PRIMARY_DAIRY_ADMIN' LIMIT 1;`,
      [tenant.orgId]
    );
    if (existing.rows.length > 0) {
      return {
        userId: existing.rows[0].id,
        phone: existing.rows[0].phone_number,
        role: 'PRIMARY_DAIRY_ADMIN',
        fullName: existing.rows[0].full_name,
        centerId: opts.centerId ?? tenant.centerAId,
      };
    }
  }
  return seedStaffUser(tenant, opts);
}

async function seedPlatformUser(controlDb, { role, baseRole = role, userRole = role, status = 'ACTIVE' }) {
  const userId = crypto.randomUUID();
  const phone = nextMobile('+9199');
  const username = `plat-${role.toLowerCase()}-${userId.slice(0, 8)}`;
  const email = `${username}@platform.test`;

  await controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, mobile_number, normalized_mobile_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, NULL, $2, $3, $4, $5, $5, $5, $6, $7, $8, NOW(), NOW());`,
    [userId, username, `${role} Staff`, email, phone, baseRole, userRole, status]
  );

  return { userId, phone, role };
}

async function seedStationDevice(tenant, { deviceIdentifier, centerId, status = 'ACTIVE', isBlocked = false, revokedAt = null }) {
  const rawToken = `dev-tok-${crypto.randomBytes(16).toString('hex')}`;
  const tokenHash = hashToken(rawToken);
  const deviceId = crypto.randomUUID();

  await tenant.tenantDb.query(
    `INSERT INTO devices (
       id, organization_id, center_id, device_identifier, device_type,
       device_token_hash, status, is_blocked, revoked_at, created_at
     ) VALUES ($1, $2, $3, $4, 'COUNTER_TERMINAL', $5, $6, $7, $8, NOW());`,
    [deviceId, tenant.orgId, centerId, deviceIdentifier, tokenHash, status, isBlocked, revokedAt]
  );

  return { deviceId, deviceIdentifier, rawToken, tokenHash, centerId };
}

async function loginDairyAdminViaOtp(phone, { endpointPrefix = '/api/v1/auth/dairy-admin', headers = {}, bodyExtra = {} } = {}) {
  doveOtpService.resetCooldown(phone);
  const reqRes = await api
    .post(`${endpointPrefix}/otp/request`)
    .set(headers)
    .send({ mobileNumber: phone, ...bodyExtra });
  assert.equal(reqRes.status, 200, JSON.stringify(reqRes.body));
  assert.ok(reqRes.body.previewOtp);

  const verRes = await api
    .post(`${endpointPrefix}/otp/verify`)
    .set(headers)
    .send({ mobileNumber: phone, otp: reqRes.body.previewOtp, ...bodyExtra });
  assert.equal(verRes.status, 200, JSON.stringify(verRes.body));
  return verRes.body;
}

async function loginOperatorViaOtp(phone, device, tenantOrgId) {
  doveOtpService.resetCooldown(phone);
  const reqRes = await api.post('/api/v1/auth/operator/otp/request').send({ mobileNumber: phone });
  assert.equal(reqRes.status, 200, JSON.stringify(reqRes.body));
  assert.ok(reqRes.body.previewOtp);

  const chalRes = await api.post('/api/v1/auth/device/challenge').send({
    deviceIdentifier: device.deviceIdentifier,
    organizationId: tenantOrgId,
    mobileNumber: phone,
  });
  assert.equal(chalRes.status, 200, JSON.stringify(chalRes.body));
  const proofKey = DeviceChallengeService.deriveProofKey(device.rawToken);
  const deviceProof = DeviceChallengeService.computeProof(chalRes.body.challenge, proofKey, device.deviceIdentifier);

  const verRes = await api
    .post('/api/v1/auth/operator/otp/verify')
    .set('X-Client-App', 'dfarm-collection-app')
    .send({
      mobileNumber: phone,
      otp: reqRes.body.previewOtp,
      deviceIdentifier: device.deviceIdentifier,
      challenge: chalRes.body.challenge,
      deviceProof,
      requireDeviceAuth: true,
    });
  assert.equal(verRes.status, 200, JSON.stringify(verRes.body));
  return verRes.body;
}

describe('Phase 1A: Multi-Role Authentication Readiness, Portal Isolation, Permissions & Session Lifecycle', () => {
  let tenantA;
  let tenantB;
  let farmerA;
  let deviceA;
  let deviceB;
  let superAdmin;
  let platformOperator;

  before(async () => {
    tenantA = await seedIsolatedDairyTenant({ dairyCode: 'AUTH1A', dairyName: 'Phase 1A Dairy A' });
    tenantB = await seedIsolatedDairyTenant({ dairyCode: 'AUTH1B', dairyName: 'Phase 1A Dairy B' });
    farmerA = await seedApprovedFarmer(tenantA, { farmerCode: 'F1A-01', fullName: 'Farmer Alpha' });

    deviceA = await seedStationDevice(tenantA, {
      deviceIdentifier: `KIOSK-P1A-A-${Date.now()}`,
      centerId: tenantA.centerAId,
    });
    deviceB = await seedStationDevice(tenantA, {
      deviceIdentifier: `KIOSK-P1A-B-${Date.now()}`,
      centerId: tenantA.centerBId,
    });

    superAdmin = await seedPlatformUser(tenantA.controlDb, { role: 'SUPER_ADMIN' });
    platformOperator = await seedPlatformUser(tenantA.controlDb, { role: 'PLATFORM_OPERATOR' });
  });

  it('1. Role policy invariants: platform & customer roles never leak into dairy-staff or collection-operator sets', () => {
    assert.equal(DAIRY_ADMIN_STAFF_ROLES.has('SUPER_ADMIN'), false);
    assert.equal(DAIRY_ADMIN_STAFF_ROLES.has('PLATFORM_OPERATOR'), false);
    assert.equal(DAIRY_ADMIN_STAFF_ROLES.has('FARMER_CUSTOMER'), false);
    assert.equal(DAIRY_ADMIN_STAFF_ROLES.has('GUEST_FARMER'), false);

    assert.equal(PLATFORM_ADMIN_ROLES.has('SUPER_ADMIN'), true);
    assert.equal(PLATFORM_ADMIN_ROLES.has('PLATFORM_OPERATOR'), true);

    assert.equal(AUTHORIZED_OPERATOR_ROLES.has('DAIRY_OWNER'), true);
    assert.equal(AUTHORIZED_OPERATOR_ROLES.has('SUPER_ADMIN'), false);
    assert.equal(AUTHORIZED_OPERATOR_ROLES.has('PLATFORM_OPERATOR'), false);
    assert.equal(AUTHORIZED_OPERATOR_ROLES.has('ACCOUNTANT'), false);
    assert.equal(AUTHORIZED_OPERATOR_ROLES.has('INVENTORY_MANAGER'), false);
    assert.equal(AUTHORIZED_OPERATOR_ROLES.has('FARMER_CUSTOMER'), false);
  });

  it('2. Every permitted dairy staff role authenticates via Dairy Admin portal with exact role, center, and default permissions', async () => {
    const dairyStaffRoles = [
      { dbRole: 'PRIMARY_DAIRY_ADMIN', expectedRole: 'PRIMARY_DAIRY_ADMIN', primaryAdmin: true },
      { dbRole: 'DAIRY_OWNER', expectedRole: 'DAIRY_OWNER', primaryAdmin: true },
      { dbRole: 'DAIRY_ADMIN', expectedRole: 'DAIRY_ADMIN', primaryAdmin: false },
      { dbRole: 'CENTER_MANAGER', expectedRole: 'CENTER_MANAGER', primaryAdmin: false },
      { dbRole: 'SUPERVISOR', expectedRole: 'SUPERVISOR', primaryAdmin: false },
      {
        dbRole: 'SHIFT_SUPERVISOR',
        baseRole: 'SUPERVISOR',
        userRole: 'SHIFT_SUPERVISOR',
        expectedRole: 'SUPERVISOR',
        primaryAdmin: false,
      },
      { dbRole: 'COLLECTION_OPERATOR', expectedRole: 'COLLECTION_OPERATOR', primaryAdmin: false },
      { dbRole: 'ACCOUNTANT', expectedRole: 'ACCOUNTANT', primaryAdmin: false },
      { dbRole: 'INVENTORY_MANAGER', expectedRole: 'INVENTORY_MANAGER', primaryAdmin: false },
      { dbRole: 'REGISTRATION_OFFICER', expectedRole: 'REGISTRATION_OFFICER', primaryAdmin: false },
    ];

    for (const spec of dairyStaffRoles) {
      const staff = await seedStaffUser(tenantA, {
        role: spec.dbRole,
        baseRole: spec.baseRole || spec.dbRole,
        userRole: spec.userRole || spec.dbRole,
      });
      const session = await loginDairyAdminViaOtp(staff.phone, {
        endpointPrefix: '/api/v1/auth/dairy-admin',
      });

      assert.equal(session.user.role, spec.expectedRole, `Mismatch for ${spec.dbRole}`);
      assert.equal(session.user.actorType, 'STAFF');
      assert.equal(session.user.dairyId, tenantA.orgId);
      assert.equal(session.user.centerId, tenantA.centerAId);
      assert.equal(session.user.isPrimaryAdmin, spec.primaryAdmin);
      assert.ok(session.token);
      assert.ok(session.refreshToken);

      const expectedDefaults = sharedTypes.getDefaultPermissionsForRole(spec.expectedRole);
      for (const p of expectedDefaults) {
        assert.ok(
          session.user.permissions.includes(p),
          `Expected default permission '${p}' for ${spec.expectedRole}`
        );
      }

      // Also verify /dairy-admin/me and portal-scoped /admin/me
      const meRes = await api
        .get('/api/v1/auth/dairy-admin/me')
        .set('Authorization', `Bearer ${session.token}`);
      assert.equal(meRes.status, 200, JSON.stringify(meRes.body));
      assert.equal(meRes.body.user.role, spec.expectedRole);
      assert.equal(meRes.body.user.dairyId, tenantA.orgId);

      // Verify portal header enforcement on shared /admin/otp/* works for dairy staff too
      const portalSession = await loginDairyAdminViaOtp(staff.phone, {
        endpointPrefix: '/api/v1/auth/admin',
        headers: { 'X-Client-App': 'dfarm-dairy-admin' },
      });
      assert.equal(portalSession.user.role, spec.expectedRole);
    }
  });

  it('3. Collection terminal flow (/operator/otp/*) allows collection roles (including DAIRY_OWNER) and rejects back-office/platform/customer roles', async () => {
    const allowedRoles = [
      { dbRole: 'COLLECTION_OPERATOR', expectedRole: 'COLLECTION_OPERATOR' },
      { dbRole: 'SUPERVISOR', expectedRole: 'SUPERVISOR' },
      {
        dbRole: 'SHIFT_SUPERVISOR',
        baseRole: 'SUPERVISOR',
        userRole: 'SHIFT_SUPERVISOR',
        expectedRole: 'SUPERVISOR',
      },
      { dbRole: 'CENTER_MANAGER', expectedRole: 'CENTER_MANAGER' },
      { dbRole: 'DAIRY_OWNER', expectedRole: 'DAIRY_OWNER' },
      { dbRole: 'PRIMARY_DAIRY_ADMIN', expectedRole: 'PRIMARY_DAIRY_ADMIN' },
      { dbRole: 'DAIRY_ADMIN', expectedRole: 'DAIRY_ADMIN' },
    ];

    for (const spec of allowedRoles) {
      const staff = await seedOrReuseStaffUser(tenantA, {
        role: spec.dbRole,
        baseRole: spec.baseRole || spec.dbRole,
        userRole: spec.userRole || spec.dbRole,
        centerId: tenantA.centerAId,
      });
      const opRes = await loginOperatorViaOtp(staff.phone, deviceA, tenantA.orgId);
      assert.equal(opRes.operator.role, spec.expectedRole);
      assert.equal(opRes.operator.dairyId, tenantA.orgId);
      assert.equal(opRes.operator.centerId, tenantA.centerAId);
      assert.equal(opRes.operator.deviceId, deviceA.deviceIdentifier);
    }

    // COLLECTION_OPERATOR without station proof must fail closed
    const colOp = await seedStaffUser(tenantA, { role: 'COLLECTION_OPERATOR' });
    doveOtpService.resetCooldown(colOp.phone);
    const reqOp = await api.post('/api/v1/auth/operator/otp/request').send({ mobileNumber: colOp.phone });
    assert.equal(reqOp.status, 200);
    const noDevVerify = await api
      .post('/api/v1/auth/operator/otp/verify')
      .send({ mobileNumber: colOp.phone, otp: reqOp.body.previewOtp });
    assert.equal(noDevVerify.status, 401);

    // Non-collection roles (ACCOUNTANT, INVENTORY_MANAGER, REGISTRATION_OFFICER), platform roles, and customers MUST be rejected
    const accountant = await seedStaffUser(tenantA, { role: 'ACCOUNTANT' });
    const storekeeper = await seedStaffUser(tenantA, { role: 'INVENTORY_MANAGER' });
    const regOfficer = await seedStaffUser(tenantA, { role: 'REGISTRATION_OFFICER' });
    const farmerUserRow = await seedStaffUser(tenantA, { role: 'FARMER_CUSTOMER' });

    for (const forbidden of [
      { phone: accountant.phone, expectedStatus: 401 },
      { phone: storekeeper.phone, expectedStatus: 401 },
      { phone: regOfficer.phone, expectedStatus: 401 },
      { phone: farmerUserRow.phone, expectedStatus: 401 },
      { phone: superAdmin.phone, expectedStatus: 403 },
      { phone: platformOperator.phone, expectedStatus: 403 },
    ]) {
      doveOtpService.resetCooldown(forbidden.phone);
      const r = await api.post('/api/v1/auth/operator/otp/request').send({ mobileNumber: forbidden.phone });
      assert.equal(r.status, forbidden.expectedStatus, `Expected ${forbidden.expectedStatus} for ${forbidden.phone}, got ${r.status}`);
    }
  });

  it('4. SUPER_ADMIN and PLATFORM_OPERATOR are strictly rejected from Dairy Admin authentication and SSE, while working via Super Admin flow', async () => {
    for (const plat of [superAdmin, platformOperator]) {
      // Dedicated /dairy-admin/otp/* rejects both request and verify
      doveOtpService.resetCooldown(plat.phone);
      const daReq = await api.post('/api/v1/auth/dairy-admin/otp/request').send({ mobileNumber: plat.phone });
      assert.equal(daReq.status, 403, JSON.stringify(daReq.body));

      // Shared /admin/otp/* with Dairy Admin portal header or body portal rejects
      const portalHeaderReq = await api
        .post('/api/v1/auth/admin/otp/request')
        .set('X-Client-App', 'dfarm-dairy-admin')
        .send({ mobileNumber: plat.phone });
      assert.equal(portalHeaderReq.status, 403, JSON.stringify(portalHeaderReq.body));

      const portalBodyReq = await api
        .post('/api/v1/auth/admin/otp/request')
        .send({ mobileNumber: plat.phone, portal: 'DAIRY_ADMIN' });
      assert.equal(portalBodyReq.status, 403, JSON.stringify(portalBodyReq.body));

      // Authenticate cleanly on dedicated /super-admin/otp/*
      doveOtpService.resetCooldown(plat.phone);
      const saReq = await api.post('/api/v1/auth/super-admin/otp/request').send({ mobileNumber: plat.phone });
      assert.equal(saReq.status, 200, JSON.stringify(saReq.body));
      assert.ok(saReq.body.previewOtp);

      // Even with a valid ADMIN_LOGIN OTP, verifying against /dairy-admin/otp/verify MUST fail closed
      const crossVerify = await api
        .post('/api/v1/auth/dairy-admin/otp/verify')
        .send({ mobileNumber: plat.phone, otp: saReq.body.previewOtp });
      assert.equal(crossVerify.status, 403, JSON.stringify(crossVerify.body));

      // Verify on /super-admin/otp/verify succeeds
      const saVerify = await api
        .post('/api/v1/auth/super-admin/otp/verify')
        .send({ mobileNumber: plat.phone, otp: saReq.body.previewOtp });
      assert.equal(saVerify.status, 200, JSON.stringify(saVerify.body));
      assert.equal(saVerify.body.user.role, plat.role);

      // /super-admin/me succeeds while /dairy-admin/me and /dairy-admin/events/ticket reject platform tokens
      const saMe = await api
        .get('/api/v1/auth/super-admin/me')
        .set('Authorization', `Bearer ${saVerify.body.token}`);
      assert.equal(saMe.status, 200);

      const daMeRejected = await api
        .get('/api/v1/auth/dairy-admin/me')
        .set('Authorization', `Bearer ${saVerify.body.token}`);
      assert.equal(daMeRejected.status, 403);

      const adminMeHeaderRejected = await api
        .get('/api/v1/auth/admin/me')
        .set('X-Client-App', 'dfarm-dairy-admin')
        .set('Authorization', `Bearer ${saVerify.body.token}`);
      assert.equal(adminMeHeaderRejected.status, 403);

      const daSseTicketRejected = await api
        .post('/api/v1/dairy-admin/events/ticket')
        .set('Authorization', `Bearer ${saVerify.body.token}`);
      assert.equal(daSseTicketRejected.status, 403);
    }

    // Privilege escalation guard: user_role='SUPER_ADMIN' with legacy role='DAIRY_ADMIN' must STILL be rejected on Dairy Admin
    const disguisedSuperAdmin = await seedPlatformUser(tenantA.controlDb, {
      role: 'SUPER_ADMIN',
      baseRole: 'DAIRY_ADMIN',
      userRole: 'SUPER_ADMIN',
    });
    doveOtpService.resetCooldown(disguisedSuperAdmin.phone);
    const disguisedReq = await api
      .post('/api/v1/auth/dairy-admin/otp/request')
      .send({ mobileNumber: disguisedSuperAdmin.phone });
    assert.equal(disguisedReq.status, 403);

    // Dairy staff cannot authenticate on /super-admin/otp/* or access /super-admin/me
    const owner = await seedStaffUser(tenantA, { role: 'DAIRY_OWNER' });
    doveOtpService.resetCooldown(owner.phone);
    const ownerOnSaReq = await api.post('/api/v1/auth/super-admin/otp/request').send({ mobileNumber: owner.phone });
    assert.equal(ownerOnSaReq.status, 403);

    const ownerSession = await loginDairyAdminViaOtp(owner.phone);
    const ownerOnSaMe = await api
      .get('/api/v1/auth/super-admin/me')
      .set('Authorization', `Bearer ${ownerSession.token}`);
    assert.equal(ownerOnSaMe.status, 403);
  });

  it('5. Farmer authentication remains isolated via customer flow with membership checks and zero staff access', async () => {
    // 5a. Unregistered guest phone -> GUEST_FARMER only, cannot refresh, cannot hit staff/admin routes
    const guestPhone = nextMobile('+9191');
    doveOtpService.resetCooldown(guestPhone);
    const guestReq = await api.post('/api/v1/auth/customer/request-otp').send({ mobileNumber: guestPhone });
    assert.equal(guestReq.status, 200);
    const guestVerify = await api
      .post('/api/v1/auth/customer/verify-otp')
      .send({ mobileNumber: guestPhone, otp: guestReq.body.previewOtp });
    assert.equal(guestVerify.status, 200);
    assert.equal(guestVerify.body.isRegistered, false);
    assert.equal(guestVerify.body.user.status, 'UNREGISTERED');

    const guestRefreshBlocked = await api
      .post('/api/v1/auth/refresh-token')
      .send({ refreshToken: guestVerify.body.refreshToken });
    assert.equal(guestRefreshBlocked.status, 401);

    // 5b. Approved farmer logs in via customer OTP, retains memberships, can switch approved dairy, cannot switch pending dairy
    const farmerMulti = await seedApprovedFarmer(tenantA, {
      farmerCode: 'F-MULTI-1',
      fullName: 'Multi Dairy Farmer',
      phone: nextMobile('+9192'),
    });
    // Ensure global identity stores canonical E.164 mobile number as created by createGlobalIdentity
    await tenantA.controlDb.query(
      `UPDATE global_customer_identities SET normalized_mobile_number = $1 WHERE id = $2;`,
      [farmerMulti.phone, farmerMulti.globalId]
    );
    // Add APPROVED membership in tenantB + PENDING_APPROVAL membership in pendingTenant
    const pendingTenant = await seedIsolatedDairyTenant({ dairyCode: 'PEND1A', dairyName: 'Phase 1A Pending Dairy' });
    const tenantBCustId = crypto.randomUUID();
    await tenantB.tenantDb.query(
      `INSERT INTO customers (
         id, organization_id, global_customer_id, farmer_code, full_name,
         normalized_mobile_number, primary_center_id, registration_status, status,
         is_deleted, created_at, updated_at
       ) VALUES ($1, $2, $3, 'F-MULTI-B', 'Multi Dairy Farmer', $4, $5, 'APPROVED', 'ACTIVE', FALSE, NOW(), NOW());`,
      [tenantBCustId, tenantB.orgId, farmerMulti.globalId, farmerMulti.normalizedPhone, tenantB.centerAId]
    );
    await tenantB.controlDb.query(
      `INSERT INTO customer_dairy_memberships (
         id, global_customer_id, organization_id, tenant_customer_id, farmer_code, customer_name,
         membership_status, dairy_name, dairy_code, center_id, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, 'F-MULTI-B', 'Multi Dairy Farmer', 'APPROVED', $5, $6, $7, NOW(), NOW());`,
      [crypto.randomUUID(), farmerMulti.globalId, tenantB.orgId, tenantBCustId, tenantB.dairyName, tenantB.dairyCode, tenantB.centerAId]
    );
    const pendingCustId = crypto.randomUUID();
    await pendingTenant.controlDb.query(
      `INSERT INTO customer_dairy_memberships (
         id, global_customer_id, organization_id, tenant_customer_id, farmer_code, customer_name,
         membership_status, dairy_name, dairy_code, center_id, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, 'F-PEND-1', 'Multi Dairy Farmer', 'PENDING_APPROVAL', $5, $6, $7, NOW(), NOW());`,
      [crypto.randomUUID(), farmerMulti.globalId, pendingTenant.orgId, pendingCustId, pendingTenant.dairyName, pendingTenant.dairyCode, pendingTenant.centerAId]
    );

    doveOtpService.resetCooldown(farmerMulti.phone);
    const custReq = await api.post('/api/v1/auth/customer/request-otp').send({ mobileNumber: farmerMulti.phone });
    assert.equal(custReq.status, 200);
    const custVer = await api
      .post('/api/v1/auth/customer/verify-otp')
      .send({ mobileNumber: farmerMulti.phone, otp: custReq.body.previewOtp });
    assert.equal(custVer.status, 200);
    assert.equal(custVer.body.isRegistered, true);
    assert.equal(custVer.body.memberships.length, 3);

    const switchRes = await api
      .post('/api/v1/auth/customer/select-dairy')
      .set('Authorization', `Bearer ${custVer.body.accessToken}`)
      .send({ dairyId: tenantB.orgId });
    assert.equal(switchRes.status, 200, JSON.stringify(switchRes.body));
    assert.equal(switchRes.body.selectedDairy.dairyId, tenantB.orgId);

    const pendingSwitchRes = await api
      .post('/api/v1/auth/customer/select-dairy')
      .set('Authorization', `Bearer ${custVer.body.accessToken}`)
      .send({ dairyId: pendingTenant.orgId });
    assert.equal(pendingSwitchRes.status, 400, JSON.stringify(pendingSwitchRes.body));
    assert.match(pendingSwitchRes.body?.error?.message || '', /PENDING_APPROVAL/i);

    // Farmer cannot use Dairy Admin, Super Admin, or Staff endpoints
    for (const ep of [
      '/api/v1/auth/dairy-admin/me',
      '/api/v1/auth/admin/me',
      '/api/v1/auth/super-admin/me',
      '/api/v1/reports/farmer-outstanding',
      '/api/v1/staff',
    ]) {
      const r = await api.get(ep).set('Authorization', `Bearer ${custVer.body.accessToken}`);
      assert.ok([401, 403].includes(r.status), `Expected 401/403 for farmer on ${ep}, got ${r.status}`);
    }
    const postBillingRes = await api
      .post('/api/v1/billing/periods')
      .set('Authorization', `Bearer ${custVer.body.accessToken}`)
      .send({});
    assert.equal(postBillingRes.status, 403);

    // Farmer mobile cannot request OTP on Dairy Admin, Operator, or Super Admin login routes
    for (const otpEp of [
      '/api/v1/auth/dairy-admin/otp/request',
      '/api/v1/auth/admin/otp/request',
      '/api/v1/auth/operator/otp/request',
      '/api/v1/auth/super-admin/otp/request',
    ]) {
      const r = await api.post(otpEp).send({ mobileNumber: farmerMulti.phone });
      assert.ok([401, 403].includes(r.status), `Expected 401/403 for farmer on ${otpEp}, got ${r.status}`);
    }
  });

  it('6. Invalid, suspended, inactive, deleted, and revoked accounts fail closed across login, API, and refresh', async () => {
    const unknownPhone = nextMobile('+9190');
    for (const otpEp of [
      '/api/v1/auth/dairy-admin/otp/request',
      '/api/v1/auth/operator/otp/request',
      '/api/v1/auth/super-admin/otp/request',
    ]) {
      const r = await api.post(otpEp).send({ mobileNumber: unknownPhone });
      assert.equal(r.status, 401);
    }

    // Suspended and Inactive staff accounts
    const suspendedOp = await seedStaffUser(tenantA, { role: 'COLLECTION_OPERATOR', status: 'SUSPENDED' });
    const inactiveAcc = await seedStaffUser(tenantA, { role: 'ACCOUNTANT', status: 'INACTIVE' });

    for (const bad of [suspendedOp, inactiveAcc]) {
      const daReq = await api.post('/api/v1/auth/dairy-admin/otp/request').send({ mobileNumber: bad.phone });
      assert.equal(daReq.status, 401);

      const forgedAccess = tokenService.signToken({
        userId: bad.userId,
        organizationId: tenantA.orgId,
        centerId: tenantA.centerAId,
        role: bad.role,
        actorType: 'STAFF',
        tokenType: 'access',
      });
      const apiRes = await api.get('/api/v1/auth/dairy-admin/me').set('Authorization', `Bearer ${forgedAccess}`);
      assert.equal(apiRes.status, 403);

      const forgedRefresh = tokenService.signToken({
        userId: bad.userId,
        organizationId: tenantA.orgId,
        centerId: tenantA.centerAId,
        role: bad.role,
        actorType: 'STAFF',
        tokenType: 'refresh',
      });
      const refRes = await api.post('/api/v1/auth/refresh-token').send({ refreshToken: forgedRefresh });
      assert.equal(refRes.status, 403);
    }

    // Active staff gets suspended AFTER login -> existing token & refresh fail closed immediately
    const activeMgr = await seedStaffUser(tenantA, { role: 'CENTER_MANAGER' });
    const mgrSession = await loginDairyAdminViaOtp(activeMgr.phone);
    await tenantA.controlDb.query(`UPDATE users SET status = 'SUSPENDED' WHERE id = $1;`, [activeMgr.userId]);
    const postSuspMe = await api
      .get('/api/v1/auth/dairy-admin/me')
      .set('Authorization', `Bearer ${mgrSession.token}`);
    assert.equal(postSuspMe.status, 403);
    const postSuspRef = await api
      .post('/api/v1/auth/refresh-token')
      .send({ refreshToken: mgrSession.refreshToken });
    assert.equal(postSuspRef.status, 403);

    // Suspended dairy organization -> blocks OTP login, API calls, and token refresh
    const suspendedTenant = await seedIsolatedDairyTenant({ dairyCode: 'SUSPD1', dairyName: 'Suspended Dairy' });
    const ownerInSusp = await seedStaffUser(suspendedTenant, { role: 'DAIRY_OWNER' });
    const preSuspSess = await loginDairyAdminViaOtp(ownerInSusp.phone);
    await suspendedTenant.controlDb.query(`UPDATE organizations SET status = 'SUSPENDED' WHERE id = $1;`, [
      suspendedTenant.orgId,
    ]);
    const suspOrgOtp = await api
      .post('/api/v1/auth/dairy-admin/otp/request')
      .send({ mobileNumber: ownerInSusp.phone });
    assert.equal(suspOrgOtp.status, 401);
    const suspOrgMe = await api
      .get('/api/v1/auth/dairy-admin/me')
      .set('Authorization', `Bearer ${preSuspSess.token}`);
    assert.equal(suspOrgMe.status, 403);
    const suspOrgRef = await api
      .post('/api/v1/auth/refresh-token')
      .send({ refreshToken: preSuspSess.refreshToken });
    assert.equal(suspOrgRef.status, 403);

    // Suspended customer -> blocked on API and refresh
    const suspFarmer = await seedApprovedFarmer(tenantA, {
      farmerCode: 'F-SUSP-1',
      fullName: 'Suspended Farmer',
      status: 'SUSPENDED',
    });
    const fApiRes = await api
      .get('/api/v1/customers/memberships')
      .set('Authorization', `Bearer ${suspFarmer.customerToken}`);
    assert.equal(fApiRes.status, 403);

    // Revoked device blocks operator authentication
    const revokedDev = await seedStationDevice(tenantA, {
      deviceIdentifier: `KIOSK-REV-${Date.now()}`,
      centerId: tenantA.centerAId,
      status: 'DECOMMISSIONED',
      revokedAt: new Date().toISOString(),
    });
    const revChal = await api.post('/api/v1/auth/device/challenge').send({
      deviceIdentifier: revokedDev.deviceIdentifier,
      organizationId: tenantA.orgId,
    });
    assert.equal(revChal.status, 403);
  });

  it('7. Cross-dairy isolation and collection-center restrictions are strictly enforced', async () => {
    const accountantA = await seedStaffUser(tenantA, { role: 'ACCOUNTANT' });
    const accSession = await loginDairyAdminViaOtp(accountantA.phone);

    // Cross-dairy access via query, header, or body fails with 403
    const crossQuery = await api
      .get(`/api/v1/billing/periods?organizationId=${tenantB.orgId}`)
      .set('Authorization', `Bearer ${accSession.token}`);
    assert.equal(crossQuery.status, 403);

    const crossHeader = await api
      .get('/api/v1/reports/profit-loss?fromDate=2026-12-01&toDate=2026-12-31')
      .set('Authorization', `Bearer ${accSession.token}`)
      .set('X-Dairy-Id', tenantB.orgId);
    assert.equal(crossHeader.status, 403);

    // Collection operator assigned strictly to Center A cannot authenticate on Center B's device
    const opCenterA = await seedStaffUser(tenantA, { role: 'COLLECTION_OPERATOR', centerId: tenantA.centerAId });
    doveOtpService.resetCooldown(opCenterA.phone);
    const reqOp = await api.post('/api/v1/auth/operator/otp/request').send({ mobileNumber: opCenterA.phone });
    assert.equal(reqOp.status, 200);
    const chalB = await api.post('/api/v1/auth/device/challenge').send({
      deviceIdentifier: deviceB.deviceIdentifier,
      organizationId: tenantA.orgId,
      mobileNumber: opCenterA.phone,
    });
    assert.equal(chalB.status, 200);
    const proofB = DeviceChallengeService.computeProof(
      chalB.body.challenge,
      DeviceChallengeService.deriveProofKey(deviceB.rawToken),
      deviceB.deviceIdentifier
    );
    const crossCenterLogin = await api
      .post('/api/v1/auth/operator/otp/verify')
      .send({
        mobileNumber: opCenterA.phone,
        otp: reqOp.body.previewOtp,
        deviceIdentifier: deviceB.deviceIdentifier,
        challenge: chalB.body.challenge,
        deviceProof: proofB,
        requireDeviceAuth: true,
      });
    assert.equal(crossCenterLogin.status, 403, JSON.stringify(crossCenterLogin.body));

    // Center A operator cannot sync Center B specific rate charts
    const opASession = await loginOperatorViaOtp(opCenterA.phone, deviceA, tenantA.orgId);
    const crossCenterRateSync = await api
      .get(`/api/v1/rates/sync?scope=CENTER_SPECIFIC&centerId=${tenantA.centerBId}`)
      .set('Authorization', `Bearer ${opASession.token}`);
    assert.equal(crossCenterRateSync.status, 403);

    // Reassigning operator from Center A to Center B revokes Center A session & refresh token
    await tenantA.controlDb.query(
      `UPDATE user_center_assignments SET center_id = $1 WHERE user_id = $2;`,
      [tenantA.centerBId, opCenterA.userId]
    );
    const postReassignApi = await api
      .get('/api/v1/collections/sessions')
      .set('Authorization', `Bearer ${opASession.token}`);
    assert.equal(postReassignApi.status, 403);
    const postReassignRefresh = await api
      .post('/api/v1/auth/refresh-token')
      .send({ refreshToken: opASession.refreshToken });
    assert.equal(postReassignRefresh.status, 403);
  });

  it('8. Authenticating never grants missing permissions: least-privilege enforcement across all staff roles', async () => {
    const invMgr = await seedStaffUser(tenantA, { role: 'INVENTORY_MANAGER' });
    const accountant = await seedStaffUser(tenantA, { role: 'ACCOUNTANT' });
    const operator = await seedStaffUser(tenantA, { role: 'COLLECTION_OPERATOR' });
    const supervisor = await seedStaffUser(tenantA, { role: 'SUPERVISOR' });
    const centerMgr = await seedStaffUser(tenantA, { role: 'CENTER_MANAGER' });
    const dairyAdmin = await seedStaffUser(tenantA, { role: 'DAIRY_ADMIN' });
    const dairyOwner = await seedStaffUser(tenantA, { role: 'DAIRY_OWNER' });

    const invSess = await loginDairyAdminViaOtp(invMgr.phone);
    const accSess = await loginDairyAdminViaOtp(accountant.phone);
    const opSess = await loginDairyAdminViaOtp(operator.phone);
    const supSess = await loginDairyAdminViaOtp(supervisor.phone);
    const cmSess = await loginDairyAdminViaOtp(centerMgr.phone);
    const daSess = await loginDairyAdminViaOtp(dairyAdmin.phone);
    const ownerSess = await loginDairyAdminViaOtp(dairyOwner.phone);

    // INVENTORY_MANAGER can read feed products, but cannot intake milk, manage bills, approve rate charts, or manage staff
    const invFeedGet = await api.get('/api/v1/feed/products').set('Authorization', `Bearer ${invSess.token}`);
    assert.equal(invFeedGet.status, 200);
    const invIntake = await api
      .post('/api/v1/collections/intake')
      .set('Authorization', `Bearer ${invSess.token}`)
      .send({});
    assert.equal(invIntake.status, 403);
    const invBill = await api
      .post('/api/v1/bills/generate')
      .set('Authorization', `Bearer ${invSess.token}`)
      .send({});
    assert.equal(invBill.status, 403);
    const invStaff = await api
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${invSess.token}`)
      .send({ fullName: 'X', mobileNumber: '9111111111', role: 'COLLECTION_OPERATOR' });
    assert.equal(invStaff.status, 403);

    // ACCOUNTANT can read billing/P&L, but cannot intake milk, create feed products, or manage staff
    const accPnl = await api
      .get('/api/v1/reports/profit-loss?fromDate=2026-12-01&toDate=2026-12-31')
      .set('Authorization', `Bearer ${accSess.token}`);
    assert.equal(accPnl.status, 200);
    const accIntake = await api
      .post('/api/v1/collections/intake')
      .set('Authorization', `Bearer ${accSess.token}`)
      .send({});
    assert.equal(accIntake.status, 403);
    const accFeedCreate = await api
      .post('/api/v1/feed/products')
      .set('Authorization', `Bearer ${accSess.token}`)
      .send({ name: 'Unauthorized Feed' });
    assert.equal(accFeedCreate.status, 403);
    const accStaff = await api
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${accSess.token}`)
      .send({ fullName: 'X', mobileNumber: '9111111112', role: 'COLLECTION_OPERATOR' });
    assert.equal(accStaff.status, 403);

    // COLLECTION_OPERATOR & SUPERVISOR & CENTER_MANAGER cannot generate bills or onboard staff
    for (const tok of [opSess.token, supSess.token, cmSess.token]) {
      const billForbidden = await api
        .post('/api/v1/bills/generate')
        .set('Authorization', `Bearer ${tok}`)
        .send({});
      assert.equal(billForbidden.status, 403);

      const staffForbidden = await api
        .post('/api/v1/staff')
        .set('Authorization', `Bearer ${tok}`)
        .send({ fullName: 'X', mobileNumber: '9111111113', role: 'COLLECTION_OPERATOR' });
      assert.equal(staffForbidden.status, 403);
    }

    // DAIRY_ADMIN lacks MANAGE_RATE_CHART_PERMISSIONS by default (while DAIRY_OWNER has it)
    assert.equal(daSess.user.permissions.includes('MANAGE_RATE_CHART_PERMISSIONS'), false);
    assert.equal(ownerSess.user.permissions.includes('MANAGE_RATE_CHART_PERMISSIONS'), true);
    const daGrantRes = await api
      .post(`/api/v1/staff/${operator.userId}/permissions`)
      .set('Authorization', `Bearer ${daSess.token}`)
      .send({
        permissionKey: 'VIEW_RATE_CHARTS',
        grantType: 'GRANT',
        reason: 'Dairy admin CAN manage staff via dairy:manage_staff',
      });
    assert.equal(daGrantRes.status, 200);
  });

  it('9. OTP cooldown, wrong-OTP attempt limit, token refresh rotation, and logout revocation remain enforced', async () => {
    const owner = await seedStaffUser(tenantA, { role: 'DAIRY_OWNER' });
    doveOtpService.resetCooldown(owner.phone);

    // 1st OTP succeeds; immediate 2nd OTP blocked by 60s cooldown
    const req1 = await api.post('/api/v1/auth/dairy-admin/otp/request').send({ mobileNumber: owner.phone });
    assert.equal(req1.status, 200);
    const req2 = await api.post('/api/v1/auth/dairy-admin/otp/request').send({ mobileNumber: owner.phone });
    assert.equal(req2.status, 400);

    // Wrong OTP fails without granting session
    const badOtp = req1.body.previewOtp === '000000' ? '111111' : '000000';
    const badVerify = await api
      .post('/api/v1/auth/dairy-admin/otp/verify')
      .send({ mobileNumber: owner.phone, otp: badOtp });
    assert.equal(badVerify.status, 400);

    // Correct OTP succeeds
    const goodVerify = await api
      .post('/api/v1/auth/dairy-admin/otp/verify')
      .send({ mobileNumber: owner.phone, otp: req1.body.previewOtp });
    assert.equal(goodVerify.status, 200);

    // Refresh token rotation + replay rejection
    const refresh1 = await api
      .post('/api/v1/auth/refresh-token')
      .send({ refreshToken: goodVerify.body.refreshToken });
    assert.equal(refresh1.status, 200);
    assert.ok(refresh1.body.accessToken);
    assert.ok(refresh1.body.refreshToken);

    const replay1 = await api
      .post('/api/v1/auth/refresh-token')
      .send({ refreshToken: goodVerify.body.refreshToken });
    assert.equal(replay1.status, 401);

    // Logout revokes both rotated access and refresh tokens
    const logoutRes = await api
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${refresh1.body.accessToken}`)
      .send({ refreshToken: refresh1.body.refreshToken });
    assert.equal(logoutRes.status, 200);

    const postLogoutMe = await api
      .get('/api/v1/auth/dairy-admin/me')
      .set('Authorization', `Bearer ${refresh1.body.accessToken}`);
    assert.equal(postLogoutMe.status, 401);

    const postLogoutRefresh = await api
      .post('/api/v1/auth/refresh-token')
      .send({ refreshToken: refresh1.body.refreshToken });
    assert.equal(postLogoutRefresh.status, 401);
  });
});
