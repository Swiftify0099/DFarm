import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  api,
  seedIsolatedDairyTenant,
  seedApprovedFarmer,
  getCapturedTestOtp,
  resetTestOtpCooldown,
} from './test-harness.mjs';
import { HmacJwtTokenService } from '../dist/infrastructure/security/HmacJwtTokenService.js';
import { buyerMembershipRepository } from '../dist/infrastructure/repositories/PostgresBuyerMembershipRepository.js';
import { accountAuthorityService } from '../dist/infrastructure/security/AccountAuthorityService.js';
import { permissionService } from '../dist/application/services/PermissionService.js';
import {
  MIGRATION_MANIFEST,
  MigrationTarget,
  resolveMigrationsDir,
  validateMigrationsDirectory,
} from '@dfarm/database';
import {
  BUYER_PERMISSIONS,
  UserRole,
  getDefaultPermissionsForRole,
} from '@dfarm/shared-types';

const jwtSvc = new HmacJwtTokenService();

function randomMobile(prefix = '96') {
  return `+91${prefix}${Math.floor(10000000 + Math.random() * 89999999)}`;
}

function makeDevicePayload(tag = 'bdev1', override = {}) {
  return {
    installationId: `buyer-inst-${tag}-${crypto.randomBytes(6).toString('hex')}`,
    deviceCredential: `buyer-cred-${tag}-${crypto.randomBytes(16).toString('hex')}`,
    deviceModel: `Pixel-${tag}`,
    deviceName: `Buyer Phone ${tag}`,
    platform: 'ANDROID',
    osVersion: '15',
    appVersion: '1.0.0',
    ...override,
  };
}

async function requestAndVerifyUnifiedOtp(phone, deviceInstallation) {
  await resetTestOtpCooldown(phone);
  const reqRes = await api
    .post('/api/v1/auth/unified/otp/request')
    .send({ mobileNumber: phone });
  assert.equal(reqRes.status, 200, `OTP request failed: ${JSON.stringify(reqRes.body)}`);
  const otp = getCapturedTestOtp(phone, 'UNIFIED_AUTH');
  assert.ok(otp, 'Test OTP must be captured');

  const verifyRes = await api
    .post('/api/v1/auth/unified/otp/verify')
    .send({ mobileNumber: phone, otp, deviceInstallation });
  return verifyRes;
}

async function seedStaffAccount(tenant, { phone, role = 'COLLECTION_OPERATOR', fullName = 'Test Staff' }) {
  const userId = crypto.randomUUID();
  const clean10 = phone.replace(/\D/g, '').slice(-10);
  const e164 = `+91${clean10}`;
  await tenant.controlDb.query(
    `INSERT INTO users (
       id, organization_id, username, full_name, email, phone_number,
       mobile_number, normalized_mobile_number, role, user_role, status, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $6, $6, $7, $7, 'ACTIVE', NOW(), NOW());`,
    [
      userId,
      tenant.orgId,
      `staff-${userId.slice(0, 8)}`,
      fullName,
      `staff-${userId.slice(0, 8)}@test.local`,
      e164,
      role,
    ]
  );
  await tenant.controlDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW());`,
    [crypto.randomUUID(), userId, tenant.centerAId]
  );
  return { userId, phone: e164, role };
}

describe('Prompt 1 — MILK_BUYER Unified Identity, Multi-Role Contexts, Permissions & Device Security', () => {
  it('1. Migration 081 catalog, idempotency, RLS policy markers, and role/permission constants are airtight', () => {
    const entry = MIGRATION_MANIFEST.find((m) => m.version === '081');
    assert.ok(entry, 'Migration 081 must be registered in MIGRATION_MANIFEST');
    assert.equal(entry.filename, '081_milk_buyer_identity_and_memberships.sql');
    assert.equal(entry.target, MigrationTarget.CONTROL_PLANE);

    const migrationsDir = resolveMigrationsDir();
    const validation = validateMigrationsDirectory(migrationsDir);
    assert.ok(validation.activeEntries >= 79, `Expected >= 79 active migrations, got ${validation.activeEntries}`);

    const sql = fs.readFileSync(path.join(migrationsDir, entry.filename), 'utf-8');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS customer_buyer_memberships/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS customer_buyer_membership_audit_events/i);
    assert.match(sql, /UNIQUE\s*\(\s*organization_id\s*,\s*global_customer_id\s*\)/i);
    assert.match(sql, /ENABLE ROW LEVEL SECURITY/i);
    assert.match(sql, /REVOKE ALL ON TABLE %I FROM PUBLIC/i);
    assert.match(sql, /deny_all_non_service/i);
    assert.match(sql, /service_role_full_access/i);
    assert.doesNotMatch(sql, /\bDROP TABLE\b/i);
    assert.doesNotMatch(sql, /\bDELETE FROM\b/i);

    assert.equal(UserRole.MILK_BUYER, 'MILK_BUYER');
    const buyerPerms = getDefaultPermissionsForRole('MILK_BUYER');
    assert.deepEqual([...buyerPerms].sort(), [...BUYER_PERMISSIONS].sort());
    for (const forbidden of [
      'collections:read',
      'collections:intake',
      'ledger:read',
      'billing:read',
      'billing:manage',
      'advances:read',
      'bonus:read',
      'biometrics:manage',
      'rfid:manage',
      'sales:retail',
      'feed:manage',
      'dairy:manage_staff',
      'platform:admin',
      'passbook:view_own',
      'bills:view_own',
    ]) {
      assert.equal(buyerPerms.includes(forbidden), false, `MILK_BUYER must NOT have ${forbidden}`);
    }
    const farmerPerms = getDefaultPermissionsForRole('FARMER_CUSTOMER');
    for (const bp of BUYER_PERMISSIONS) {
      assert.equal(farmerPerms.includes(bp), false, `FARMER_CUSTOMER must NOT inherit ${bp}`);
    }
  });

  it('2. Buyer-only phone routes DIRECT_BUYER_DASHBOARD, enforces unverified guard, and issues isolated MILK_BUYER JWT', async () => {
    const dairyA = await seedIsolatedDairyTenant({ dairyName: 'Buyer Dairy A', dairyCode: 'BYRA' });
    const phone = randomMobile('96');

    const created = await buyerMembershipRepository.createOrEnsureBuyerMembership({
      phone,
      organizationId: dairyA.orgId,
      displayName: 'Asha Milk Buyer',
      createdBy: dairyA.adminId,
      actorRole: 'DAIRY_ADMIN',
    });
    assert.equal(created.isDuplicate, false);
    assert.equal(created.globalIdentityCreated, true);
    assert.equal(created.membership.phoneVerifiedAt, null, 'Admin creation must NOT mark phone verified');

    // Verify no tenant customer record was created for Buyer
    const custCheck = await dairyA.tenantDb.query(
      `SELECT id FROM customers WHERE normalized_mobile_number = $1 OR normalized_mobile_number = $2;`,
      [phone, phone.replace(/\D/g, '').slice(-10)]
    );
    assert.equal(custCheck.rows.length, 0, 'Buyer must NOT have a Farmer customers row');

    // Forged JWT before OTP verification must fail closed (403 PHONE_NOT_VERIFIED)
    const preVerifyToken = jwtSvc.signToken({
      userId: created.membership.id,
      buyerMembershipId: created.membership.id,
      organizationId: dairyA.orgId,
      globalCustomerId: created.membership.globalCustomerId,
      role: 'MILK_BUYER',
      actorType: 'CUSTOMER',
      tokenType: 'access',
    });
    const preVerifyRes = await api
      .get('/api/v1/buyer/me')
      .set('Authorization', `Bearer ${preVerifyToken}`);
    assert.equal(preVerifyRes.status, 403);
    assert.equal(preVerifyRes.body?.code || preVerifyRes.body?.error?.code, 'PHONE_NOT_VERIFIED');

    // Now duplicate assignment is handled idempotently
    const dup = await buyerMembershipRepository.createOrEnsureBuyerMembership({
      phone,
      organizationId: dairyA.orgId,
      displayName: 'Asha Duplicate',
      createdBy: dairyA.adminId,
      actorRole: 'DAIRY_ADMIN',
    });
    assert.equal(dup.isDuplicate, true);
    assert.equal(dup.membership.id, created.membership.id);

    const auditRes = await dairyA.controlDb.query(
      `SELECT event_type FROM customer_buyer_membership_audit_events WHERE buyer_membership_id = $1 ORDER BY created_at ASC;`,
      [created.membership.id]
    );
    const auditTypes = auditRes.rows.map((r) => r.event_type);
    assert.ok(auditTypes.includes('BUYER_MEMBERSHIP_CREATED'));
    assert.ok(auditTypes.includes('BUYER_MEMBERSHIP_DUPLICATE_IGNORED'));

    // Unified OTP verifies phone & routes directly to DIRECT_BUYER_DASHBOARD
    const dev1 = makeDevicePayload('buyeronly1');
    const verifyRes = await requestAndVerifyUnifiedOtp(phone, dev1);
    assert.equal(verifyRes.status, 200, JSON.stringify(verifyRes.body));
    assert.equal(verifyRes.body.routingDecision, 'DIRECT_BUYER_DASHBOARD');
    assert.equal(verifyRes.body.requiresContextSelection, false);
    assert.equal(verifyRes.body.actorType, 'CUSTOMER');
    assert.equal(verifyRes.body.role, 'MILK_BUYER');
    assert.equal(verifyRes.body.buyerMembershipId, created.membership.id);
    assert.equal(verifyRes.body.customer, undefined, 'Buyer session must NOT attach Farmer customer payload');

    const buyerToken = verifyRes.body.accessToken;
    const buyerRefresh = verifyRes.body.refreshToken;
    const claims = jwtSvc.verifyToken(buyerToken);
    assert.equal(claims.actorType, 'CUSTOMER');
    assert.equal(claims.role, 'MILK_BUYER');
    assert.equal(claims.organizationId, dairyA.orgId);
    assert.equal(claims.buyerMembershipId, created.membership.id);

    // Buyer self-profile succeeds and exposes ONLY buyer data
    const meRes = await api.get('/api/v1/buyer/me').set('Authorization', `Bearer ${buyerToken}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.buyerMembershipId, created.membership.id);
    assert.equal(meRes.body.data.role, 'MILK_BUYER');
    assert.equal(meRes.body.data.farmerCode, undefined);

    // Refresh preserves MILK_BUYER + buyerMembershipId (never mutates to FARMER_CUSTOMER)
    const refreshRes = await api
      .post('/api/v1/auth/refresh-token')
      .send({ refreshToken: buyerRefresh });
    assert.equal(refreshRes.status, 200, JSON.stringify(refreshRes.body));
    const refreshedClaims = jwtSvc.verifyToken(refreshRes.body.accessToken);
    assert.equal(refreshedClaims.actorType, 'CUSTOMER');
    assert.equal(refreshedClaims.role, 'MILK_BUYER');
    assert.equal(refreshedClaims.buyerMembershipId, created.membership.id);
    assert.equal(refreshedClaims.organizationId, dairyA.orgId);

    // Legacy customer OTP verify must NOT treat Buyer-only phone as a Farmer
    await resetTestOtpCooldown(phone);
    const legReq = await api.post('/api/v1/auth/request-otp').send({ mobileNumber: phone });
    assert.equal(legReq.status, 200);
    const legOtp = getCapturedTestOtp(phone, 'CUSTOMER_AUTH');
    const legVerify = await api
      .post('/api/v1/auth/verify-otp')
      .send({ mobileNumber: phone, otp: legOtp });
    assert.equal(legVerify.status, 200);
    assert.equal(legVerify.body.isRegistered, false, 'Buyer-only phone must remain unregistered in Farmer-only legacy flow');
    assert.equal(legVerify.body.user.role, 'GUEST_FARMER');
  });

  it('3. Multi-role matrix: Farmer+Buyer (same dairy), Staff+Buyer, Farmer+Staff+Buyer, and Multi-Dairy Buyer coexist cleanly', async () => {
    const dairyA = await seedIsolatedDairyTenant({ dairyName: 'Multi Dairy A', dairyCode: 'MDA' });
    const dairyB = await seedIsolatedDairyTenant({ dairyName: 'Multi Dairy B', dairyCode: 'MDB' });

    // 3a. Farmer + Buyer in SAME dairy — farmer record must remain 100% intact
    const farmerA = await seedApprovedFarmer(dairyA, { fullName: 'Ramesh Farmer', farmerCode: 'F-101' });
    const beforeCustRes = await dairyA.tenantDb.query(
      `SELECT id, farmer_code, full_name, status, registration_status FROM customers WHERE id = $1;`,
      [farmerA.customerId]
    );
    const beforeMemRes = await dairyA.controlDb.query(
      `SELECT id, tenant_customer_id, farmer_code, membership_status FROM customer_dairy_memberships WHERE tenant_customer_id = $1;`,
      [farmerA.customerId]
    );

    const sameDairyBuyer = await buyerMembershipRepository.createOrEnsureBuyerMembership({
      phone: farmerA.phone,
      organizationId: dairyA.orgId,
      displayName: 'Ramesh Buyer',
    });
    assert.equal(sameDairyBuyer.globalIdentityCreated, false, 'Must reuse existing global_customer_identities row');
    assert.equal(sameDairyBuyer.membership.globalCustomerId, farmerA.globalId);

    // Farmer tables unchanged
    const afterCustRes = await dairyA.tenantDb.query(
      `SELECT id, farmer_code, full_name, status, registration_status FROM customers WHERE id = $1;`,
      [farmerA.customerId]
    );
    const afterMemRes = await dairyA.controlDb.query(
      `SELECT id, tenant_customer_id, farmer_code, membership_status FROM customer_dairy_memberships WHERE tenant_customer_id = $1;`,
      [farmerA.customerId]
    );
    assert.deepEqual(afterCustRes.rows, beforeCustRes.rows);
    assert.deepEqual(afterMemRes.rows, beforeMemRes.rows);

    // 3b. Farmer + Staff + Buyer on the SAME mobile number
    await seedStaffAccount(dairyA, {
      phone: farmerA.phone,
      role: 'COLLECTION_OPERATOR',
      fullName: 'Ramesh Operator',
    });
    const tripleRes = await requestAndVerifyUnifiedOtp(farmerA.phone, makeDevicePayload('triple1'));
    assert.equal(tripleRes.status, 200);
    assert.equal(tripleRes.body.routingDecision, 'CONTEXT_CHOOSER');
    assert.equal(tripleRes.body.requiresContextSelection, true);
    const types = tripleRes.body.contexts.map((c) => c.contextType).sort();
    assert.deepEqual(types, ['BUYER', 'FARMER', 'STAFF']);

    const buyerCtx = tripleRes.body.contexts.find((c) => c.contextType === 'BUYER');
    const farmerCtx = tripleRes.body.contexts.find((c) => c.contextType === 'FARMER');
    const staffCtx = tripleRes.body.contexts.find((c) => c.contextType === 'STAFF');

    // Spoofing role mismatch is rejected
    const spoofRes = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: tripleRes.body.proofToken,
      contextId: buyerCtx.contextId,
      role: 'FARMER_CUSTOMER',
    });
    assert.equal(spoofRes.status, 403);

    // Selecting each context works cleanly
    const selBuyer = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: tripleRes.body.proofToken,
      contextId: buyerCtx.contextId,
    });
    assert.equal(selBuyer.status, 200);
    assert.equal(selBuyer.body.role, 'MILK_BUYER');
    assert.equal(selBuyer.body.actorType, 'CUSTOMER');

    const selFarmer = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: tripleRes.body.proofToken,
      contextId: farmerCtx.contextId,
    });
    assert.equal(selFarmer.status, 200);
    assert.equal(selFarmer.body.role, 'FARMER_CUSTOMER');

    const selStaff = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: tripleRes.body.proofToken,
      contextId: staffCtx.contextId,
    });
    assert.equal(selStaff.status, 200);
    assert.equal(selStaff.body.actorType, 'STAFF');
    assert.equal(selStaff.body.role, 'COLLECTION_OPERATOR');

    // Single identity row check (match canonical E.164 or 10-digit)
    const clean10Farmer = farmerA.phone.replace(/\D/g, '').slice(-10);
    const e164Farmer = `+91${clean10Farmer}`;
    const gCount = await dairyA.controlDb.query(
      `SELECT COUNT(*)::int AS cnt FROM global_customer_identities WHERE normalized_mobile_number = $1 OR normalized_mobile_number = $2;`,
      [e164Farmer, clean10Farmer]
    );
    assert.equal(Number(gCount.rows[0].cnt), 1);

    // 3c. Staff + Buyer only
    const sbPhone = randomMobile('95');
    await seedStaffAccount(dairyA, { phone: sbPhone, role: 'ACCOUNTANT', fullName: 'Sita Staff' });
    await buyerMembershipRepository.createOrEnsureBuyerMembership({
      phone: sbPhone,
      organizationId: dairyA.orgId,
      displayName: 'Sita Buyer',
    });
    const sbRes = await requestAndVerifyUnifiedOtp(sbPhone, makeDevicePayload('sb1'));
    assert.equal(sbRes.status, 200);
    assert.equal(sbRes.body.routingDecision, 'CONTEXT_CHOOSER');
    assert.deepEqual(sbRes.body.contexts.map((c) => c.contextType).sort(), ['BUYER', 'STAFF']);

    // 3d. Multi-dairy Buyer (Dairy A + Dairy B)
    const mdPhone = randomMobile('94');
    const mdA = await buyerMembershipRepository.createOrEnsureBuyerMembership({
      phone: mdPhone,
      organizationId: dairyA.orgId,
      displayName: 'Meera Buyer A',
    });
    const mdB = await buyerMembershipRepository.createOrEnsureBuyerMembership({
      phone: mdPhone,
      organizationId: dairyB.orgId,
      displayName: 'Meera Buyer B',
    });
    const mdRes = await requestAndVerifyUnifiedOtp(mdPhone, makeDevicePayload('mdb1'));
    assert.equal(mdRes.status, 200);
    assert.equal(mdRes.body.routingDecision, 'CONTEXT_CHOOSER');
    assert.equal(mdRes.body.contexts.length, 2);

    const pickB = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: mdRes.body.proofToken,
      contextId: `buyer:${dairyB.orgId}:${mdB.membership.id}`,
    });
    assert.equal(pickB.status, 200);
    assert.equal(pickB.body.selectedContext.organizationId, dairyB.orgId);

    // Cross-user contextId theft rejected
    const crossUserRes = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: mdRes.body.proofToken,
      contextId: buyerCtx.contextId,
    });
    assert.equal(crossUserRes.status, 403);

    // Farmer without Buyer membership cannot request Buyer context or spoof MILK_BUYER
    const pureFarmer = await seedApprovedFarmer(dairyA, { fullName: 'Pure Farmer' });
    const pfRes = await requestAndVerifyUnifiedOtp(pureFarmer.phone, makeDevicePayload('pf1'));
    assert.equal(pfRes.status, 200);
    assert.equal(pfRes.body.routingDecision, 'DIRECT_FARMER_DASHBOARD');
    const pfSpoof = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: pfRes.body.proofToken,
      contextId: `buyer:${dairyA.orgId}:${mdA.membership.id}`,
    });
    assert.equal(pfSpoof.status, 403);
    const pfRoleSpoof = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: pfRes.body.proofToken,
      contextId: `farmer:${dairyA.orgId}:${pureFarmer.customerId}`,
      role: 'MILK_BUYER',
    });
    assert.equal(pfRoleSpoof.status, 403);
  });

  it('4. Suspended/Revoked Buyer memberships cannot obtain or retain sessions', async () => {
    const dairyA = await seedIsolatedDairyTenant({ dairyName: 'Block Dairy', dairyCode: 'BLKD' });
    const phone = randomMobile('93');
    const mem = await buyerMembershipRepository.createOrEnsureBuyerMembership({
      phone,
      organizationId: dairyA.orgId,
      displayName: 'Blocked Buyer',
    });

    const blkDev = makeDevicePayload('blk1');
    const loginRes = await requestAndVerifyUnifiedOtp(phone, blkDev);
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.routingDecision, 'DIRECT_BUYER_DASHBOARD');
    const activeToken = loginRes.body.accessToken;
    assert.equal((await api.get('/api/v1/buyer/me').set('Authorization', `Bearer ${activeToken}`)).status, 200);

    // Suspend -> existing token blocked immediately & login blocked
    await buyerMembershipRepository.updateStatus({
      buyerMembershipId: mem.membership.id,
      organizationId: dairyA.orgId,
      status: 'SUSPENDED',
      reason: 'Compliance hold',
    });
    assert.equal((await api.get('/api/v1/buyer/me').set('Authorization', `Bearer ${activeToken}`)).status, 403);
    const suspLogin = await requestAndVerifyUnifiedOtp(phone, makeDevicePayload('blk1b'));
    assert.equal(suspLogin.status, 200);
    assert.equal(suspLogin.body.routingDecision, 'CUSTOMER_MEMBERSHIP_BLOCKED');
    assert.equal(suspLogin.body.accessToken, undefined);
    const trySelectSusp = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: suspLogin.body.proofToken,
      contextId: `buyer:${dairyA.orgId}:${mem.membership.id}`,
    });
    assert.equal(trySelectSusp.status, 403);

    // Revoke -> revoked_at persisted and blocked (re-use registered device so 2-device cap isn't hit)
    const revoked = await buyerMembershipRepository.updateStatus({
      buyerMembershipId: mem.membership.id,
      organizationId: dairyA.orgId,
      status: 'REVOKED',
      reason: 'Removed by dairy',
    });
    assert.ok(revoked.revokedAt, 'REVOKED buyer membership must set revoked_at');
    const revLogin = await requestAndVerifyUnifiedOtp(phone, blkDev);
    assert.equal(revLogin.status, 200);
    assert.equal(revLogin.body.routingDecision, 'CUSTOMER_MEMBERSHIP_BLOCKED');
    assert.equal(revLogin.body.accessToken, undefined);
  });

  it('5. MILK_BUYER is strictly denied on Farmer, Biometric, Collection, Ledger, Billing, Staff, Sales, Dairy Admin & Super Admin APIs', async () => {
    const dairyA = await seedIsolatedDairyTenant({ dairyName: 'Isolation Dairy', dairyCode: 'ISOD' });
    const farmer = await seedApprovedFarmer(dairyA, { fullName: 'Victim Farmer' });
    const buyerPhone = randomMobile('92');
    const buyer = await buyerMembershipRepository.createOrEnsureBuyerMembership({
      phone: buyerPhone,
      organizationId: dairyA.orgId,
      displayName: 'Isolated Buyer',
    });
    const loginRes = await requestAndVerifyUnifiedOtp(buyerPhone, makeDevicePayload('iso1'));
    assert.equal(loginRes.status, 200);
    const buyerToken = loginRes.body.accessToken;
    const h = { Authorization: `Bearer ${buyerToken}` };

    const deniedChecks = [
      ['get', '/api/v1/customers/me'],
      ['get', '/api/v1/customers/memberships'],
      ['post', '/api/v1/customers/switch-dairy', { dairyId: dairyA.orgId }],
      ['get', `/api/v1/customers/${farmer.customerId}`],
      ['get', `/api/v1/customers/${farmer.customerId}/status`],
      ['put', `/api/v1/customers/${farmer.customerId}/bank-details`, { bankName: 'SBI', accountNumber: '123456789012', ifscCode: 'SBIN0001234' }],
      ['post', '/api/v1/customers/events/ticket'],
      ['post', '/api/v1/customers/biometrics/update', { embedding: [] }],
      ['get', `/api/v1/customers/${farmer.customerId}/face-status`],
      ['get', '/api/v1/identity/face-models'],
      ['post', '/api/v1/identity/face/detect-and-embed', { imageBase64: 'abc' }],
      ['get', '/api/v1/collections/history'],
      ['get', '/api/v1/ledger/balance'],
      ['get', '/api/v1/bills'],
      ['get', '/api/v1/billing/periods'],
      ['get', '/api/v1/bonus/schemes'],
      ['get', '/api/v1/payments/payouts'],
      ['get', '/api/v1/inventory'],
      ['get', '/api/v1/rates/charts'],
      ['post', '/api/v1/dairy-admin/events/ticket'],
      ['get', '/api/v1/super-admin/dashboard/metrics'],
      ['get', '/api/v1/dashboard/metrics'],
      ['post', '/api/v1/sales/retail', {}],
      ['post', '/api/v1/customers/register', { mobileNumber: buyerPhone, organizationId: dairyA.orgId }],
    ];

    for (const [method, url, body] of deniedChecks) {
      let req = api[method](url).set(h);
      if (body !== undefined) req = req.send(body);
      const res = await req;
      assert.equal(
        res.status,
        403,
        `Expected 403 for MILK_BUYER on ${method.toUpperCase()} ${url}, got ${res.status}: ${JSON.stringify(res.body)}`
      );
    }

    // Farmer token cannot access /api/v1/buyer/me
    const farmerLogin = await requestAndVerifyUnifiedOtp(farmer.phone, makeDevicePayload('farmchk'));
    assert.equal(farmerLogin.status, 200);
    const farmerOnBuyer = await api
      .get('/api/v1/buyer/me')
      .set('Authorization', `Bearer ${farmerLogin.body.accessToken}`);
    assert.equal(farmerOnBuyer.status, 403);

    // Cross-dairy mismatch on verifyBuyer fails closed
    await assert.rejects(
      () =>
        accountAuthorityService.verifyBuyer({
          buyerMembershipId: buyer.membership.id,
          claimedOrganizationId: crypto.randomUUID(),
        }),
      (err) => err?.code === 'TENANT_CONTEXT_MISMATCH'
    );

    // PermissionService blocks granting staff perms to MILK_BUYER
    await assert.rejects(
      () =>
        permissionService.grantOrRevokePermission({
          organizationId: dairyA.orgId,
          targetUserId: buyer.membership.id,
          actorUserId: dairyA.adminId,
          actorRole: 'DAIRY_ADMIN',
          permissionKey: 'collections:intake',
          grantType: 'GRANT',
          reason: 'Should fail',
        }),
      () => true
    );
  });

  it('6. Two-device limit, role switching without extra slots, and instant revocation apply identically to MILK_BUYER', async () => {
    const dairyA = await seedIsolatedDairyTenant({ dairyName: 'Device Dairy', dairyCode: 'DEVD' });
    const farmer = await seedApprovedFarmer(dairyA, { fullName: 'MultiDev User' });
    await seedStaffAccount(dairyA, { phone: farmer.phone, role: 'COLLECTION_OPERATOR', fullName: 'MultiDev Staff' });
    await buyerMembershipRepository.createOrEnsureBuyerMembership({
      phone: farmer.phone,
      organizationId: dairyA.orgId,
      displayName: 'MultiDev Buyer',
    });

    const dev1 = makeDevicePayload('slot1');
    const dev2 = makeDevicePayload('slot2');
    const dev3 = makeDevicePayload('slot3');

    // Device 1 registers PRIMARY
    const login1 = await requestAndVerifyUnifiedOtp(farmer.phone, dev1);
    assert.equal(login1.status, 200);
    assert.equal(login1.body.mobileDeviceSlot, 'PRIMARY');
    const buyerCtx = login1.body.contexts.find((c) => c.contextType === 'BUYER');
    const farmerCtx = login1.body.contexts.find((c) => c.contextType === 'FARMER');

    // Switch Farmer -> Buyer on Device 1 (no extra slot!)
    const selFarmer1 = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: login1.body.proofToken,
      contextId: farmerCtx.contextId,
    });
    assert.equal(selFarmer1.status, 200);
    const selBuyer1 = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: login1.body.proofToken,
      contextId: buyerCtx.contextId,
    });
    assert.equal(selBuyer1.status, 200);
    assert.equal(selBuyer1.body.activeDevices.length, 1);

    // Device 2 registers SECONDARY
    const login2 = await requestAndVerifyUnifiedOtp(farmer.phone, dev2);
    assert.equal(login2.status, 200);
    assert.equal(login2.body.mobileDeviceSlot, 'SECONDARY');
    const selBuyer2 = await api.post('/api/v1/auth/unified/context/select').send({
      proofToken: login2.body.proofToken,
      contextId: buyerCtx.contextId,
    });
    assert.equal(selBuyer2.status, 200);
    const buyerTokenDev2 = selBuyer2.body.accessToken;
    const secondaryId = login2.body.mobileDeviceId;

    // Device 3 is BLOCKED with 409 DEVICE_LIMIT_REACHED
    const login3 = await requestAndVerifyUnifiedOtp(farmer.phone, dev3);
    assert.equal(login3.status, 409);
    assert.equal(login3.body?.error?.code || login3.body?.code, 'DEVICE_LIMIT_REACHED');

    // Revoking SECONDARY immediately invalidates Device 2's MILK_BUYER token while Device 1 stays active
    const revokeRes = await api
      .post(`/api/v1/auth/unified/devices/${secondaryId}/revoke`)
      .set('Authorization', `Bearer ${selBuyer1.body.accessToken}`)
      .send({ reason: 'Testing buyer device revocation' });
    assert.equal(revokeRes.status, 200);

    const revokedCheck = await api
      .get('/api/v1/buyer/me')
      .set('Authorization', `Bearer ${buyerTokenDev2}`);
    assert.equal(revokedCheck.status, 401);
    assert.ok(
      ['TOKEN_REVOKED', 'MOBILE_DEVICE_REVOKED'].includes(
        revokedCheck.body?.error?.code || revokedCheck.body?.code
      ),
      `Expected TOKEN_REVOKED or MOBILE_DEVICE_REVOKED, got ${JSON.stringify(revokedCheck.body)}`
    );

    const primaryStillActive = await api
      .get('/api/v1/buyer/me')
      .set('Authorization', `Bearer ${selBuyer1.body.accessToken}`);
    assert.equal(primaryStillActive.status, 200);
  });
});
