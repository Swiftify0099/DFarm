import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';
import { doveOtpService } from '../dist/infrastructure/otp/DoveOtpService.js';
import { HmacJwtTokenService } from '../dist/infrastructure/security/HmacJwtTokenService.js';

const jwtSvc = new HmacJwtTokenService();

function makeDevicePayload(tag = 'dev1', override = {}) {
  return {
    installationId: `inst-${tag}-${'a'.repeat(12)}`,
    deviceCredential: `cred-secret-${tag}-${'b'.repeat(24)}`,
    deviceModel: `Pixel-${tag}`,
    deviceName: `My Phone ${tag}`,
    platform: 'ANDROID',
    osVersion: '14',
    appVersion: '1.0.0',
    ...override,
  };
}

function randomMobile(prefix = '98') {
  return `+91${prefix}${Math.floor(10000000 + Math.random() * 89999999)}`;
}

async function seedPendingOrBlockedFarmer(tenant, { phone, membershipStatus, customerStatus, fullName }) {
  const customerId = crypto.randomUUID();
  const clean10 = phone.replace(/\D/g, '').slice(-10);
  const e164 = `+91${clean10}`;
  const globalId = crypto.randomUUID();

  await tenant.controlDb.query(
    `INSERT INTO global_customer_identities (id, normalized_mobile_number, phone_verified_at, created_at, updated_at)
     VALUES ($1, $2, NOW(), NOW(), NOW())
     ON CONFLICT (normalized_mobile_number) DO UPDATE SET phone_verified_at = NOW()
     RETURNING id;`,
    [globalId, e164]
  );

  const gRow = await tenant.controlDb.query(
    `SELECT id FROM global_customer_identities WHERE normalized_mobile_number = $1 LIMIT 1;`,
    [e164]
  );
  const resolvedGlobalId = gRow.rows[0].id;

  await tenant.controlDb.query(
    `INSERT INTO customer_dairy_memberships (
       id, global_customer_id, organization_id, tenant_customer_id, farmer_code, customer_name,
       membership_status, dairy_name, dairy_code, center_id, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW());`,
    [
      crypto.randomUUID(),
      resolvedGlobalId,
      tenant.orgId,
      customerId,
      `F-${Math.floor(1000 + Math.random() * 8999)}`,
      fullName,
      membershipStatus,
      tenant.dairyName,
      tenant.dairyCode,
      tenant.centerAId,
    ]
  );

  await tenant.tenantDb.query(
    `INSERT INTO customers (
       id, organization_id, global_customer_id, farmer_code, full_name,
       normalized_mobile_number, primary_center_id, registration_status, status,
       is_deleted, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE, NOW(), NOW());`,
    [
      customerId,
      tenant.orgId,
      resolvedGlobalId,
      `F-${Math.floor(1000 + Math.random() * 8999)}`,
      fullName,
      clean10,
      tenant.centerAId,
      membershipStatus,
      customerStatus,
    ]
  );

  return { customerId, globalId: resolvedGlobalId, phone: e164 };
}

async function seedMembershipForExistingGlobalFarmer(tenant, globalId, phone, { farmerCode, fullName, status = 'APPROVED' }) {
  const customerId = crypto.randomUUID();
  const clean10 = phone.replace(/\D/g, '').slice(-10);

  await tenant.controlDb.query(
    `INSERT INTO customer_dairy_memberships (
       id, global_customer_id, organization_id, tenant_customer_id, farmer_code, customer_name,
       membership_status, dairy_name, dairy_code, center_id, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW());`,
    [
      crypto.randomUUID(),
      globalId,
      tenant.orgId,
      customerId,
      farmerCode,
      fullName,
      status,
      tenant.dairyName,
      tenant.dairyCode,
      tenant.centerAId,
    ]
  );

  await tenant.tenantDb.query(
    `INSERT INTO customers (
       id, organization_id, global_customer_id, farmer_code, full_name,
       normalized_mobile_number, primary_center_id, registration_status, status,
       is_deleted, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE', FALSE, NOW(), NOW());`,
    [customerId, tenant.orgId, globalId, farmerCode, fullName, clean10, tenant.centerAId, status]
  );

  await tenant.tenantDb.query(
    `INSERT INTO customer_ledger_accounts (id, organization_id, customer_id, current_balance, updated_at)
     VALUES ($1, $2, $3, 0.00, NOW()) ON CONFLICT (customer_id) DO NOTHING;`,
    [crypto.randomUUID(), tenant.orgId, customerId]
  );

  return customerId;
}

async function seedStaffInOrg(tenant, { phone, role, fullName, status = 'ACTIVE', centerId }) {
  const userId = crypto.randomUUID();
  const clean10 = phone.replace(/\D/g, '').slice(-10);
  const e164 = `+91${clean10}`;
  const uname = `u_${clean10}_${crypto.randomBytes(2).toString('hex')}`;

  await tenant.controlDb.query(
    `INSERT INTO users (
       id, organization_id, username, full_name, email,
       phone_number, mobile_number, normalized_mobile_number,
       role, user_role, status, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $10, NOW(), NOW());`,
    [userId, tenant.orgId, uname, fullName, `${uname}@dfarm.local`, e164, clean10, e164, role, status]
  );

  await tenant.controlDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW());`,
    [crypto.randomUUID(), userId, centerId || tenant.centerAId]
  );

  return { userId, phone: e164 };
}

async function requestAndVerifyUnifiedOtp(phone, deviceInstallation) {
  doveOtpService.resetCooldown(phone);
  const reqRes = await api.post('/api/v1/auth/unified/otp/request').send({ mobileNumber: phone });
  assert.equal(reqRes.status, 200, `OTP request failed: ${JSON.stringify(reqRes.body)}`);
  assert.ok(reqRes.body.previewOtp, 'Expected previewOtp in strict test mode');

  const verRes = await api.post('/api/v1/auth/unified/otp/verify').send({
    mobileNumber: phone,
    otp: reqRes.body.previewOtp,
    ...(deviceInstallation ? { deviceInstallation } : {}),
  });
  return { reqRes, verRes };
}

describe('DDFarm Phase 0A — Unified Identity, Contexts, Staff Invites & Personal Device Security', () => {
  beforeEach(() => {
    doveOtpService.resetCooldown('+919999999999');
  });

  // ===========================================================================
  // 1. CUSTOMER REGRESSION (Existing legacy flows remain 100% functional)
  // ===========================================================================
  it('1. Legacy customer OTP, guest registration, approved farmer collections/ledger, refresh rotation, and logout remain preserved', async () => {
    const tenant = await seedIsolatedDairyTenant({ dairyName: 'Sahyadri Customer Coop' });
    const existingPhone = randomMobile('96');
    const farmer = await seedApprovedFarmer(tenant, { phone: existingPhone, fullName: 'Suresh Patil' });
    // Legacy VerifyCustomerOtpUseCase looks up E.164 in global_customer_identities
    await tenant.controlDb.query(
      `UPDATE global_customer_identities SET normalized_mobile_number = $1 WHERE id = $2;`,
      [existingPhone, farmer.globalId]
    );

    // 1a. Existing customer OTP request & verify
    doveOtpService.resetCooldown(existingPhone);
    const reqOtp = await api.post('/api/v1/auth/request-otp').send({ mobileNumber: existingPhone });
    assert.equal(reqOtp.status, 200);
    const verOtp = await api.post('/api/v1/auth/verify-otp').send({
      mobileNumber: existingPhone,
      otp: reqOtp.body.previewOtp,
    });
    assert.equal(verOtp.status, 200);
    assert.equal(verOtp.body.isRegistered, true, JSON.stringify(verOtp.body));
    assert.equal(verOtp.body.user.status, 'APPROVED');
    assert.ok(verOtp.body.accessToken);
    assert.ok(verOtp.body.refreshToken);

    // 1b. Farmer diary & ledger endpoints work
    const historyRes = await api
      .get('/api/v1/collection/history')
      .set('Authorization', `Bearer ${verOtp.body.accessToken}`);
    assert.equal(historyRes.status, 200, JSON.stringify(historyRes.body));

    const ledgerRes = await api
      .get('/api/v1/ledger/summary')
      .set('Authorization', `Bearer ${verOtp.body.accessToken}`);
    assert.equal(ledgerRes.status, 200, JSON.stringify(ledgerRes.body));

    const entriesRes = await api
      .get('/api/v1/ledger/entries')
      .set('Authorization', `Bearer ${verOtp.body.accessToken}`);
    assert.equal(entriesRes.status, 200, JSON.stringify(entriesRes.body));

    // 1c. Refresh token rotation & replay protection
    const rot1 = await api.post('/api/v1/auth/refresh-token').send({ refreshToken: verOtp.body.refreshToken });
    assert.equal(rot1.status, 200);
    assert.ok(rot1.body.accessToken);
    assert.ok(rot1.body.refreshToken);

    const replay = await api.post('/api/v1/auth/refresh-token').send({ refreshToken: verOtp.body.refreshToken });
    assert.equal(replay.status, 401);
    assert.equal(replay.body?.error?.code || replay.body?.code, 'TOKEN_REVOKED');

    // 1d. Logout revokes access token
    const logoutRes = await api
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${rot1.body.accessToken}`)
      .send({ refreshToken: rot1.body.refreshToken });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await api
      .get('/api/v1/customers/me')
      .set('Authorization', `Bearer ${rot1.body.accessToken}`);
    assert.equal(afterLogout.status, 401);

    // 1e. Unregistered phone gets GUEST_FARMER token & can register without creating duplicate person
    const brandNewPhone = randomMobile('95');
    doveOtpService.resetCooldown(brandNewPhone);
    const reqNew = await api.post('/api/v1/auth/customer/request-otp').send({ mobileNumber: brandNewPhone });
    assert.equal(reqNew.status, 200);
    const verNew = await api.post('/api/v1/auth/customer/verify-otp').send({
      mobileNumber: brandNewPhone,
      otp: reqNew.body.previewOtp,
    });
    assert.equal(verNew.status, 200);
    assert.equal(verNew.body.isRegistered, false);
    assert.equal(verNew.body.user.status, 'UNREGISTERED');
  });

  // ===========================================================================
  // 2. NO PRE-OTP ENUMERATION & UNIFIED CONTEXT RESOLUTION MATRIX
  // ===========================================================================
  it('2. Unified OTP request never enumerates accounts pre-OTP across farmer, staff, super-admin, and unknown phones', async () => {
    const tenant = await seedIsolatedDairyTenant();
    const farmer = await seedApprovedFarmer(tenant);
    const staffPhone = randomMobile('94');
    await seedStaffInOrg(tenant, { phone: staffPhone, role: 'COLLECTION_OPERATOR', fullName: 'Op PreOtp' });
    const superPhone = randomMobile('93');
    await tenant.controlDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, normalized_mobile_number, role, user_role, status)
       VALUES ($1, NULL, $2, 'Platform SA', $3, $4, $4, 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE');`,
      [crypto.randomUUID(), `sa_${Date.now()}`, `sa_${Date.now()}@dfarm.local`, superPhone]
    );
    const unknownPhone = randomMobile('92');

    const responses = [];
    for (const p of [farmer.phone, staffPhone, superPhone, unknownPhone]) {
      doveOtpService.resetCooldown(p);
      const res = await api.post('/api/v1/auth/unified/otp/request').send({ mobileNumber: p });
      assert.equal(res.status, 200);
      responses.push(res.body);
    }

    // Response shape & structure are uniform regardless of whether account is farmer, staff, super-admin, or non-existent
    for (const r of responses) {
      assert.equal(r.success, true);
      assert.equal(r.cooldownSeconds, 60);
      assert.equal(r.contexts, undefined);
      assert.equal(r.actorType, undefined);
    }
  });

  it('3. Single approved farmer routes DIRECT_FARMER_DASHBOARD; multi-dairy farmer routes CUSTOMER_SELECT_DAIRY & switches cleanly', async () => {
    const tenant1 = await seedIsolatedDairyTenant({ dairyName: 'Sahyadri Dairy One' });
    const tenant2 = await seedIsolatedDairyTenant({ dairyName: 'Krishna Dairy Two' });
    const phone = randomMobile('91');
    const farmer1 = await seedApprovedFarmer(tenant1, { phone, fullName: 'Prakash Kulkarni' });

    const dev1 = makeDevicePayload('farmer-single');
    const { verRes } = await requestAndVerifyUnifiedOtp(phone, dev1);
    assert.equal(verRes.status, 200);
    assert.equal(verRes.body.routingDecision, 'DIRECT_FARMER_DASHBOARD');
    assert.equal(verRes.body.actorType, 'CUSTOMER');
    assert.equal(verRes.body.role, 'FARMER_CUSTOMER');
    assert.equal(verRes.body.mobileDeviceSlot, 'PRIMARY');
    assert.ok(verRes.body.accessToken);

    const decoded = jwtSvc.verifyToken(verRes.body.accessToken);
    assert.equal(decoded.personId, verRes.body.personId);
    assert.equal(decoded.mobileDeviceId, verRes.body.mobileDeviceId);
    assert.equal(decoded.deviceId, undefined, 'Personal mobile token must NOT reuse station deviceId');

    // Add 2nd approved dairy membership for same human
    await seedMembershipForExistingGlobalFarmer(tenant2, farmer1.globalId, phone, {
      farmerCode: 'KR-002',
      fullName: 'Prakash Kulkarni',
      status: 'APPROVED',
    });

    const { verRes: multiVer } = await requestAndVerifyUnifiedOtp(phone, dev1);
    assert.equal(multiVer.status, 200);
    assert.equal(multiVer.body.routingDecision, 'CUSTOMER_SELECT_DAIRY');
    assert.equal(multiVer.body.contexts.length, 2);
    assert.equal(multiVer.body.accessToken, undefined, 'Must await context selection before issuing session');

    // proofToken cannot access operational routes directly
    const badUse = await api.get('/api/v1/customers/me').set('Authorization', `Bearer ${multiVer.body.proofToken}`);
    assert.equal(badUse.status, 401);

    const select2 = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: multiVer.body.proofToken,
      contextId: multiVer.body.contexts.find((c) => c.organizationId === tenant2.orgId).contextId,
      deviceInstallation: dev1,
    });
    assert.equal(select2.status, 200);
    assert.equal(select2.body.user.selectedDairyId, tenant2.orgId);
    assert.equal(select2.body.mobileDeviceId, verRes.body.mobileDeviceId);
  });

  it('4. Staff-only phone routes DIRECT_STAFF_DASHBOARD; Same phone as Farmer + Staff in SAME dairy routes CONTEXT_CHOOSER without duplicating identity and blocks spoofing', async () => {
    const tenant = await seedIsolatedDairyTenant({ dairyName: 'Unified Gokul Dairy' });
    const dualPhone = randomMobile('90');
    await seedApprovedFarmer(tenant, { phone: dualPhone, fullName: 'Dattatray Shinde' });
    await seedStaffInOrg(tenant, {
      phone: dualPhone,
      role: 'COLLECTION_OPERATOR',
      fullName: 'Dattatray Shinde',
    });

    // Pure staff phone check first
    const pureStaffPhone = randomMobile('89');
    await seedStaffInOrg(tenant, {
      phone: pureStaffPhone,
      role: 'CENTER_MANAGER',
      fullName: 'Sunil Patil',
    });
    const staffOnlyRes = await requestAndVerifyUnifiedOtp(pureStaffPhone, makeDevicePayload('staff-only'));
    assert.equal(staffOnlyRes.verRes.status, 200);
    assert.equal(staffOnlyRes.verRes.body.routingDecision, 'DIRECT_STAFF_DASHBOARD');
    assert.equal(staffOnlyRes.verRes.body.actorType, 'STAFF');
    assert.equal(staffOnlyRes.verRes.body.role, 'CENTER_MANAGER');

    // Dual-role same-dairy phone check
    const dualDev = makeDevicePayload('dual-same-org');
    const { verRes } = await requestAndVerifyUnifiedOtp(dualPhone, dualDev);
    assert.equal(verRes.status, 200);
    assert.equal(verRes.body.routingDecision, 'CONTEXT_CHOOSER');
    assert.equal(verRes.body.contexts.length, 2);

    const farmerCtx = verRes.body.contexts.find((c) => c.contextType === 'FARMER');
    const staffCtx = verRes.body.contexts.find((c) => c.contextType === 'STAFF');
    assert.ok(farmerCtx && staffCtx);
    assert.equal(farmerCtx.organizationId, tenant.orgId);
    assert.equal(staffCtx.organizationId, tenant.orgId);

    // Spoof attempt 1: fake org / non-owned contextId -> 403 UNAUTHORIZED_CONTEXT
    const fakeTenant = await seedIsolatedDairyTenant({ dairyName: 'Victim Dairy' });
    const spoof1 = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: verRes.body.proofToken,
      contextId: `staff:${fakeTenant.orgId}:${crypto.randomUUID()}`,
      deviceInstallation: dualDev,
    });
    assert.equal(spoof1.status, 403);
    assert.equal(spoof1.body.error.code, 'UNAUTHORIZED_CONTEXT');

    // Spoof attempt 2: valid farmer contextId but client tries to escalate role -> 403 UNAUTHORIZED_CONTEXT
    const spoof2 = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: verRes.body.proofToken,
      contextId: farmerCtx.contextId,
      role: 'DAIRY_OWNER',
      deviceInstallation: dualDev,
    });
    assert.equal(spoof2.status, 403);
    assert.equal(spoof2.body.error.code, 'UNAUTHORIZED_CONTEXT');

    // Legitimate staff selection succeeds with same single personId & PRIMARY device
    const selectStaff = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: verRes.body.proofToken,
      contextId: staffCtx.contextId,
      deviceInstallation: dualDev,
    });
    assert.equal(selectStaff.status, 200);
    assert.equal(selectStaff.body.actorType, 'STAFF');
    assert.equal(selectStaff.body.role, 'COLLECTION_OPERATOR');
    assert.equal(selectStaff.body.personId, verRes.body.personId);

    // Authenticated GET /contexts lists both contexts & allows switching to Farmer context cleanly
    const ctxList = await api
      .get('/api/v1/auth/unified/contexts')
      .set('Authorization', `Bearer ${selectStaff.body.accessToken}`);
    assert.equal(ctxList.status, 200);
    assert.equal(ctxList.body.personId, verRes.body.personId);
    assert.equal(ctxList.body.contexts.length, 2);

    const switchFarmer = await api
      .post('/api/v1/auth/unified/context/select')
      .set('Authorization', `Bearer ${selectStaff.body.accessToken}`)
      .send({ contextId: farmerCtx.contextId });
    assert.equal(switchFarmer.status, 200);
    assert.equal(switchFarmer.body.actorType, 'CUSTOMER');
    assert.equal(switchFarmer.body.role, 'FARMER_CUSTOMER');
    assert.equal(switchFarmer.body.personId, verRes.body.personId);
    assert.equal(switchFarmer.body.mobileDeviceId, selectStaff.body.mobileDeviceId);
  });

  it('5. Multi-dairy staff (no LIMIT 1), inactive staff, suspended org, pending/rejected farmer, and SUPER_ADMIN portal blocking behave cleanly', async () => {
    const dairyA = await seedIsolatedDairyTenant({ dairyName: 'MultiDairy A' });
    const dairyB = await seedIsolatedDairyTenant({ dairyName: 'MultiDairy B' });
    const multiStaffPhone = randomMobile('88');

    await seedStaffInOrg(dairyA, { phone: multiStaffPhone, role: 'DAIRY_ADMIN', fullName: 'Kiran More' });
    await seedStaffInOrg(dairyB, { phone: multiStaffPhone, role: 'ACCOUNTANT', fullName: 'Kiran More' });

    const { verRes: multiStaffRes } = await requestAndVerifyUnifiedOtp(
      multiStaffPhone,
      makeDevicePayload('multi-staff')
    );
    assert.equal(multiStaffRes.status, 200);
    assert.equal(multiStaffRes.body.routingDecision, 'STAFF_DAIRY_SELECT');
    assert.equal(multiStaffRes.body.contexts.length, 2);

    // Inactive staff phone -> 403 ACCOUNT_SUSPENDED post-OTP
    const suspendedStaffPhone = randomMobile('87');
    await seedStaffInOrg(dairyA, {
      phone: suspendedStaffPhone,
      role: 'COLLECTION_OPERATOR',
      fullName: 'Suspended Op',
      status: 'SUSPENDED',
    });
    const { verRes: suspRes } = await requestAndVerifyUnifiedOtp(
      suspendedStaffPhone,
      makeDevicePayload('susp-staff')
    );
    assert.equal(suspRes.status, 403);
    assert.equal(suspRes.body.error.code, 'ACCOUNT_SUSPENDED');

    // Suspended org -> 403 ORG_SUSPENDED post-OTP
    const dairySusp = await seedIsolatedDairyTenant({ dairyName: 'Suspended Dairy' });
    const suspOrgPhone = randomMobile('86');
    await seedStaffInOrg(dairySusp, { phone: suspOrgPhone, role: 'DAIRY_ADMIN', fullName: 'Admin Susp' });
    await dairySusp.controlDb.query(`UPDATE organizations SET status = 'SUSPENDED' WHERE id = $1;`, [dairySusp.orgId]);
    const { verRes: suspOrgRes } = await requestAndVerifyUnifiedOtp(suspOrgPhone, makeDevicePayload('susp-org'));
    assert.equal(suspOrgRes.status, 403);
    assert.equal(suspOrgRes.body.error.code, 'ORG_SUSPENDED');

    // Super Admin phone -> 403 PORTAL_ROLE_FORBIDDEN post-OTP
    const saPhone = randomMobile('85');
    await dairyA.controlDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, normalized_mobile_number, role, user_role, status)
       VALUES ($1, NULL, $2, 'Root SA', $3, $4, $4, 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE');`,
      [crypto.randomUUID(), `sa_u_${Date.now()}`, `sa_u_${Date.now()}@dfarm.local`, saPhone]
    );
    const { verRes: saRes } = await requestAndVerifyUnifiedOtp(saPhone, makeDevicePayload('sa-dev'));
    assert.equal(saRes.status, 403);
    assert.equal(saRes.body.error.code, 'PORTAL_ROLE_FORBIDDEN');

    // Pending farmer -> CUSTOMER_PENDING_APPROVAL
    const pendingPhone = randomMobile('84');
    await seedPendingOrBlockedFarmer(dairyA, {
      phone: pendingPhone,
      membershipStatus: 'PENDING_APPROVAL',
      customerStatus: 'ACTIVE',
      fullName: 'Pending Producer',
    });
    const { verRes: pendRes } = await requestAndVerifyUnifiedOtp(pendingPhone, makeDevicePayload('pend-dev'));
    assert.equal(pendRes.status, 200, JSON.stringify(pendRes.body));
    assert.equal(pendRes.body.routingDecision, 'CUSTOMER_PENDING_APPROVAL');
    assert.equal(pendRes.body.user.status, 'PENDING_APPROVAL');

    // Rejected farmer -> CUSTOMER_MEMBERSHIP_BLOCKED (no operational token issued)
    const rejectedPhone = randomMobile('83');
    await seedPendingOrBlockedFarmer(dairyA, {
      phone: rejectedPhone,
      membershipStatus: 'REJECTED',
      customerStatus: 'INACTIVE',
      fullName: 'Rejected Producer',
    });
    const { verRes: rejRes } = await requestAndVerifyUnifiedOtp(rejectedPhone, makeDevicePayload('rej-dev'));
    assert.equal(rejRes.status, 200);
    assert.equal(rejRes.body.routingDecision, 'CUSTOMER_MEMBERSHIP_BLOCKED');
    assert.equal(rejRes.body.membershipStatus, 'REJECTED');
    assert.equal(rejRes.body.accessToken, undefined);

    // Brand new unregistered phone -> CUSTOMER_DAIRY_DISCOVERY + guest token bound to PRIMARY personal device
    const brandNewPhone = randomMobile('82');
    const guestDev = makeDevicePayload('guest-new-dev');
    const { verRes: guestRes } = await requestAndVerifyUnifiedOtp(brandNewPhone, guestDev);
    assert.equal(guestRes.status, 200);
    assert.equal(guestRes.body.routingDecision, 'CUSTOMER_DAIRY_DISCOVERY');
    assert.equal(guestRes.body.role, 'GUEST_FARMER');
    assert.ok(guestRes.body.accessToken);
    assert.equal(guestRes.body.mobileDeviceSlot, 'PRIMARY');
  });

  // ===========================================================================
  // 3. PERSONAL DEVICE CAP (MAX 2), CONCURRENCY, REVOCATION & RECOVERY
  // ===========================================================================
  it('6. Personal device cap enforces PRIMARY, SECONDARY (+ alert), rejects 3rd & concurrent races, blocks silent PRIMARY revoke, and invalidates revoked tokens immediately', async () => {
    const dairyA = await seedIsolatedDairyTenant({ dairyName: 'Cap Dairy A' });
    const dairyB = await seedIsolatedDairyTenant({ dairyName: 'Cap Dairy B' });
    const phone = randomMobile('81');
    const farmer = await seedApprovedFarmer(dairyA, { phone, fullName: 'Device Owner' });
    await seedMembershipForExistingGlobalFarmer(dairyB, farmer.globalId, phone, {
      farmerCode: 'CB-01',
      fullName: 'Device Owner',
    });

    const dev1 = makeDevicePayload('slot1');
    const dev2 = makeDevicePayload('slot2');
    const dev3 = makeDevicePayload('slot3');

    // Login #1 -> PRIMARY
    const login1 = await requestAndVerifyUnifiedOtp(phone, dev1);
    assert.equal(login1.verRes.status, 200);
    assert.equal(login1.verRes.body.mobileDeviceSlot, 'PRIMARY');
    const primaryDeviceId = login1.verRes.body.mobileDeviceId;

    const sel1 = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: login1.verRes.body.proofToken,
      contextId: login1.verRes.body.contexts[0].contextId,
      deviceInstallation: dev1,
    });
    assert.equal(sel1.status, 200);
    const primaryToken = sel1.body.accessToken;

    // Logout and relogin on SAME device -> idempotent slot PRIMARY retained!
    await api
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ refreshToken: sel1.body.refreshToken });

    const relogin1 = await requestAndVerifyUnifiedOtp(phone, dev1);
    assert.equal(relogin1.verRes.status, 200);
    assert.equal(relogin1.verRes.body.mobileDeviceId, primaryDeviceId);
    assert.equal(relogin1.verRes.body.mobileDeviceSlot, 'PRIMARY');

    const sel1Again = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: relogin1.verRes.body.proofToken,
      contextId: relogin1.verRes.body.contexts[0].contextId,
      deviceInstallation: dev1,
    });
    assert.equal(sel1Again.status, 200);
    const primaryAccess2 = sel1Again.body.accessToken;

    // Login #2 across Dairy B -> becomes SECONDARY even when selecting Dairy B! (person-wide limit)
    doveOtpService.resetCooldown(phone);
    const req2 = await api.post('/api/v1/auth/unified/otp/request').send({ mobileNumber: phone });
    const ver2 = await api.post('/api/v1/auth/unified/otp/verify').send({
      mobileNumber: phone,
      otp: req2.body.previewOtp,
      deviceInstallation: dev2,
    });
    assert.equal(ver2.status, 200);
    assert.equal(ver2.body.mobileDeviceSlot, 'SECONDARY');
    const secondaryDeviceId = ver2.body.mobileDeviceId;

    const sel2 = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: ver2.body.proofToken,
      contextId: ver2.body.contexts.find((c) => c.organizationId === dairyB.orgId).contextId,
      deviceInstallation: dev2,
    });
    assert.equal(sel2.status, 200, `sel2 failed: ${JSON.stringify(sel2.body)}`);
    const secondaryAccess = sel2.body.accessToken;
    const secondaryRefresh = sel2.body.refreshToken;

    // Primary sees NEW_SECONDARY_DEVICE alert
    const devListOnPrimary = await api
      .get('/api/v1/auth/unified/devices')
      .set('Authorization', `Bearer ${primaryAccess2}`);
    assert.equal(devListOnPrimary.status, 200);
    assert.equal(devListOnPrimary.body.activeDevices.length, 2);
    assert.ok(devListOnPrimary.body.unreadAlertsCount >= 1);
    assert.equal(devListOnPrimary.body.alerts[0].alertType, 'NEW_SECONDARY_DEVICE');

    // Login #3 -> rejected with 409 DEVICE_LIMIT_REACHED + masked activeDevices
    const login3 = await requestAndVerifyUnifiedOtp(phone, dev3);
    assert.equal(login3.verRes.status, 409);
    assert.equal(login3.verRes.body.error.code, 'DEVICE_LIMIT_REACHED');
    assert.equal(login3.verRes.body.error.details.maxDevices, 2);
    assert.equal(login3.verRes.body.error.details.activeDevices.length, 2);

    // Proof tampering check: same installationId as dev1 with wrong deviceCredential -> 403 DEVICE_PROOF_REJECTED
    const spoofDev = await api
      .post('/api/v1/auth/unified/devices/register')
      .set('Authorization', `Bearer ${primaryAccess2}`)
      .send({
        deviceInstallation: makeDevicePayload('slot1', {
          deviceCredential: 'wrong-credential-secret-value-123456',
        }),
      });
    assert.equal(spoofDev.status, 403);
    assert.equal(spoofDev.body.error.code, 'DEVICE_PROOF_REJECTED');

    // Direct PRIMARY revocation rejected with 403 PRIMARY_RECOVERY_REQUIRED
    const tryRevokePrimary = await api
      .post(`/api/v1/auth/unified/devices/${primaryDeviceId}/revoke`)
      .set('Authorization', `Bearer ${secondaryAccess}`)
      .send({ reason: 'Malicious primary take-over attempt' });
    assert.equal(tryRevokePrimary.status, 403);
    assert.equal(tryRevokePrimary.body.error.code, 'PRIMARY_RECOVERY_REQUIRED');

    // Revoke SECONDARY from PRIMARY -> succeeds cleanly; farmer data preserved; secondary tokens invalidated!
    const revSec = await api
      .post(`/api/v1/auth/unified/devices/${secondaryDeviceId}/revoke`)
      .set('Authorization', `Bearer ${primaryAccess2}`)
      .send({ reason: 'Sold old secondary tablet' });
    assert.equal(revSec.status, 200);
    assert.equal(revSec.body.activeDevices.length, 1);

    // Revoked SECONDARY access token & refresh token immediately fail!
    const secAccessFail = await api
      .get('/api/v1/customers/me')
      .set('Authorization', `Bearer ${secondaryAccess}`);
    assert.equal(secAccessFail.status, 401);

    const secRefreshFail = await api.post('/api/v1/auth/refresh-token').send({ refreshToken: secondaryRefresh });
    assert.equal(secRefreshFail.status, 401);
    assert.equal(secRefreshFail.body.error.code, 'MOBILE_DEVICE_REVOKED');

    // Farmer memberships/account remain intact after device revocation!
    const memAfterRevoke = await api
      .get('/api/v1/customers/memberships')
      .set('Authorization', `Bearer ${primaryAccess2}`);
    assert.equal(memAfterRevoke.status, 200);

    // Replacement 2nd device (dev3) can now take SECONDARY!
    const login3Success = await requestAndVerifyUnifiedOtp(phone, dev3);
    assert.equal(login3Success.verRes.status, 200);
    assert.equal(login3Success.verRes.body.mobileDeviceSlot, 'SECONDARY');
    const dev3Id = login3Success.verRes.body.mobileDeviceId;

    // Concurrent race test: revoke dev3, then race dev4 vs dev5 concurrently -> strictly 1 succeeds, 1 hits DEVICE_LIMIT_REACHED!
    const revDev3 = await api
      .post(`/api/v1/auth/unified/devices/${dev3Id}/revoke`)
      .set('Authorization', `Bearer ${primaryAccess2}`)
      .send({ reason: 'Resetting secondary for concurrency race' });
    assert.equal(revDev3.status, 200);

    const dev4 = makeDevicePayload('race4');
    const dev5 = makeDevicePayload('race5');
    const [raceA, raceB] = await Promise.all([
      api.post('/api/v1/auth/unified/devices/register').set('Authorization', `Bearer ${primaryAccess2}`).send({ deviceInstallation: dev4 }),
      api.post('/api/v1/auth/unified/devices/register').set('Authorization', `Bearer ${primaryAccess2}`).send({ deviceInstallation: dev5 }),
    ]);

    const statuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409], `Expected [200, 409] on concurrent 2nd/3rd race, got ${statuses}`);

    // Primary Device Recovery via OTP -> revokes lost PRIMARY, binds replacement PRIMARY, invalidates old PRIMARY token!
    doveOtpService.resetCooldown(phone);
    const recReq = await api.post('/api/v1/auth/unified/devices/recovery/otp/request').send({ mobileNumber: phone });
    assert.equal(recReq.status, 200);

    const replacementPrimary = makeDevicePayload('new-primary');
    const recComplete = await api.post('/api/v1/auth/unified/devices/recovery/complete').send({
      mobileNumber: phone,
      otp: recReq.body.previewOtp,
      reason: 'Primary phone lost in transit',
      deviceInstallation: replacementPrimary,
    });
    assert.equal(recComplete.status, 200);
    assert.equal(recComplete.body.recovery.revokedPrimaryDevice.id, primaryDeviceId);
    assert.equal(recComplete.body.recovery.registeredPrimaryDevice.slot, 'PRIMARY');
    assert.equal(recComplete.body.recovery.activeDevices.length, 2);

    // Lost PRIMARY token immediately rejected!
    const oldPrimaryBlocked = await api
      .get('/api/v1/auth/unified/devices')
      .set('Authorization', `Bearer ${primaryAccess2}`);
    assert.equal(oldPrimaryBlocked.status, 401);
  });

  // ===========================================================================
  // 4. STAFF INVITATIONS & COMPATIBILITY WITH LEGACY ADMIN/KIOSK
  // ===========================================================================
  it('7. Authorized Staff Invitations work single-use with OTP & reject overrides, while Farmers cannot create Dairies/Invites and Kiosk/Admin routes stay intact', async () => {
    const tenantA = await seedIsolatedDairyTenant({ dairyName: 'Invite Dairy A' });
    const tenantB = await seedIsolatedDairyTenant({ dairyName: 'Invite Dairy B' });
    const farmer = await seedApprovedFarmer(tenantA);

    // Farmer cannot create a dairy organization (Super Admin only)
    const farmerCreateDairy = await api
      .post('/api/v1/dairies')
      .set('Authorization', `Bearer ${farmer.customerToken}`)
      .send({ name: 'Rogue Dairy', code: 'ROGUE1' });
    assert.equal(farmerCreateDairy.status, 403);

    // Farmer cannot issue staff invitations
    const farmerInvite = await api
      .post('/api/v1/staff/invitations')
      .set('Authorization', `Bearer ${farmer.customerToken}`)
      .send({ fullName: 'Rogue', mobileNumber: randomMobile('79'), role: 'DAIRY_ADMIN' });
    assert.equal(farmerInvite.status, 403);

    // Dairy Admin creates expiring invitation for staff member in Dairy A
    const invitedPhone = randomMobile('78');
    const createInv = await api
      .post('/api/v1/staff/invitations')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        fullName: 'Anita Deshmukh',
        mobileNumber: invitedPhone,
        role: 'COLLECTION_OPERATOR',
        centerId: tenantA.centerAId,
      });
    assert.equal(createInv.status, 201);
    const invToken = createInv.body.data.activationToken;
    assert.ok(invToken);

    // Validate token returns masked phone + dairy/role metadata
    const valRes = await api.get(`/api/v1/staff/invitations/validate?token=${encodeURIComponent(invToken)}`);
    assert.equal(valRes.status, 200);
    assert.equal(valRes.body.data.organizationId, tenantA.orgId);
    assert.equal(valRes.body.data.role, 'COLLECTION_OPERATOR');

    // Request invitation OTP
    doveOtpService.resetCooldown(invitedPhone);
    const otpReq = await api.post('/api/v1/staff/invitations/otp/request').send({ token: invToken });
    assert.equal(otpReq.status, 200);

    // Client override attempt (trying to escalate role to DAIRY_ADMIN or change dairy) rejected 403
    const overrideTry = await api.post('/api/v1/staff/invitations/activate').send({
      token: invToken,
      otp: otpReq.body.previewOtp,
      role: 'DAIRY_ADMIN',
    });
    assert.equal(overrideTry.status, 403);
    assert.equal(overrideTry.body.code, 'INVITATION_OVERRIDE_FORBIDDEN');

    // Valid activation succeeds
    const activateOk = await api.post('/api/v1/staff/invitations/activate').send({
      token: invToken,
      otp: otpReq.body.previewOtp,
    });
    assert.equal(activateOk.status, 200);
    assert.equal(activateOk.body.data.role, 'COLLECTION_OPERATOR');

    // Single-use replay blocked
    const replayActivate = await api.post('/api/v1/staff/invitations/activate').send({
      token: invToken,
      otp: otpReq.body.previewOtp,
    });
    assert.equal(replayActivate.status, 400);
    assert.equal(replayActivate.body.code, 'INVITATION_ALREADY_USED');

    // Same verified staff person invited by Dairy B becomes active in Dairy B too (multi-dairy staff via invitations)
    const createInvB = await api
      .post('/api/v1/staff/invitations')
      .set('Authorization', `Bearer ${tenantB.adminToken}`)
      .send({
        fullName: 'Anita Deshmukh',
        mobileNumber: invitedPhone,
        role: 'ACCOUNTANT',
        centerId: tenantB.centerAId,
      });
    assert.equal(createInvB.status, 201);
    doveOtpService.resetCooldown(invitedPhone);
    const otpReqB = await api.post('/api/v1/staff/invitations/otp/request').send({ token: createInvB.body.data.activationToken });
    const actB = await api.post('/api/v1/staff/invitations/activate').send({
      token: createInvB.body.data.activationToken,
      otp: otpReqB.body.previewOtp,
    });
    assert.equal(actB.status, 200);

    // Unified login now resolves BOTH dairies for Anita
    const { verRes: anitaUnified } = await requestAndVerifyUnifiedOtp(invitedPhone, makeDevicePayload('anita-dev'));
    assert.equal(anitaUnified.status, 200);
    assert.equal(anitaUnified.body.routingDecision, 'STAFF_DAIRY_SELECT');
    assert.equal(anitaUnified.body.contexts.length, 2);

    // Legacy Admin OTP still works for Dairy Admin
    const adminRow = await tenantA.controlDb.query(
      `SELECT phone_number FROM users WHERE id = $1 LIMIT 1;`,
      [tenantA.adminId]
    );
    const adminPhone = adminRow.rows[0].phone_number;
    doveOtpService.resetCooldown(adminPhone);
    const legacyAdminReq = await api
      .post('/api/v1/auth/dairy-admin/otp/request')
      .send({ mobileNumber: adminPhone });
    assert.equal(legacyAdminReq.status, 200, JSON.stringify(legacyAdminReq.body));
    const legacyAdminVer = await api
      .post('/api/v1/auth/dairy-admin/otp/verify')
      .send({ mobileNumber: adminPhone, otp: legacyAdminReq.body.previewOtp });
    assert.equal(legacyAdminVer.status, 200, JSON.stringify(legacyAdminVer.body));
    assert.ok(legacyAdminVer.body.token);

    // Kiosk / station operator compatibility: operatorToken with station `deviceId` (not personal mobileDeviceId) works on /staff
    const stationRes = await api.get('/api/v1/staff').set('Authorization', `Bearer ${tenantA.operatorToken}`);
    assert.notEqual(stationRes.status, 401);

    // Super Admin portal rejects dairy staff (401/403) and works strictly for platform SUPER_ADMIN
    const rejectStaffAtSuper = await api
      .post('/api/v1/auth/super-admin/otp/request')
      .send({ mobileNumber: adminPhone });
    assert.ok(rejectStaffAtSuper.status === 401 || rejectStaffAtSuper.status === 403);

    // Kiosk / station challenge endpoint stays backwards compatible
    const challengeRes = await api
      .post('/api/v1/auth/device/challenge')
      .send({ organizationId: tenantA.orgId, deviceId: 'KIOSK-TEST-01' });
    assert.notEqual(challengeRes.status, 404);

    // Unregistered guest farmer with personal device binding preserves mobileDeviceId through /customers/register
    const guestRegPhone = randomMobile('77');
    const guestRegDev = makeDevicePayload('guest-reg-flow');
    const { verRes: guestOtp } = await requestAndVerifyUnifiedOtp(guestRegPhone, guestRegDev);
    assert.equal(guestOtp.status, 200);
    assert.equal(guestOtp.body.routingDecision, 'CUSTOMER_DAIRY_DISCOVERY');

    const regRes = await api
      .post('/api/v1/customers/register')
      .set('Authorization', `Bearer ${guestOtp.body.accessToken}`)
      .send({
        dairyId: tenantA.orgId,
        organizationId: tenantA.orgId,
        centerId: tenantA.centerAId,
        fullName: 'Fresh Producer',
        mobileNumber: guestRegPhone,
        village: 'Kolhapur',
        authorizedMilkCategories: ['COW'],
      });
    assert.equal(regRes.status, 201, `Guest register failed: ${JSON.stringify(regRes.body)}`);
    assert.ok(regRes.body.accessToken);
    const postRegClaims = jwtSvc.verifyToken(regRes.body.accessToken);
    assert.equal(postRegClaims.mobileDeviceId, guestOtp.body.mobileDeviceId);
    assert.equal(postRegClaims.mobileDeviceSlot, 'PRIMARY');
    assert.equal(postRegClaims.personId, guestOtp.body.personId);
  });
});
