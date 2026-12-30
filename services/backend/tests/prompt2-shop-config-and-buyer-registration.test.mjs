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
  tokenService,
} from './test-harness.mjs';
import {
  MIGRATION_MANIFEST,
  MigrationTarget,
  resolveMigrationsDir,
  validateMigrationsDirectory,
} from '@dfarm/database';
import { getDefaultPermissionsForRole } from '@dfarm/shared-types';

function randomMobile(prefix = '91') {
  return `${prefix}${Math.floor(10000000 + Math.random() * 89999999)}`;
}

function makeDevicePayload(tag = 'p2dev', override = {}) {
  return {
    installationId: `p2-inst-${tag}-${crypto.randomBytes(6).toString('hex')}`,
    deviceCredential: `p2-cred-${tag}-${crypto.randomBytes(16).toString('hex')}`,
    deviceModel: `Pixel-${tag}`,
    deviceName: `P2 Phone ${tag}`,
    platform: 'ANDROID',
    osVersion: '15',
    appVersion: '1.0.0',
    ...override,
  };
}

async function seedSuperAdmin(controlDb) {
  const id = crypto.randomUUID();
  const phone = `+9199${Math.floor(10000000 + Math.random() * 89999999)}`;
  await controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, NULL, $2, 'Prompt2 Super Admin', $3, $4, 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE', NOW(), NOW());`,
    [id, `sa-${id.slice(0, 8)}`, `sa-${id.slice(0, 8)}@test.local`, phone]
  );
  const token = tokenService.signToken({
    userId: id,
    role: 'SUPER_ADMIN',
    actorType: 'STAFF',
    fullName: 'Prompt2 Super Admin',
    phoneNumber: phone,
  });
  return { id, phone, token };
}

async function seedStaffWithPhone(tenant, { phone, role, fullName }) {
  const id = crypto.randomUUID();
  const clean10 = phone.replace(/\D/g, '').slice(-10);
  const e164 = `+91${clean10}`;
  await tenant.controlDb.query(
    `INSERT INTO users (
       id, organization_id, username, full_name, email, phone_number,
       mobile_number, normalized_mobile_number, role, user_role, status, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $6, $6, $7, $7, 'ACTIVE', NOW(), NOW());`,
    [id, tenant.orgId, `stf-${id.slice(0, 8)}`, fullName, `stf-${id.slice(0, 8)}@test.local`, e164, role]
  );
  await tenant.controlDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW());`,
    [crypto.randomUUID(), id, tenant.centerAId]
  );
  const token = tokenService.signToken({
    userId: id,
    organizationId: tenant.orgId,
    centerId: tenant.centerAId,
    role,
    actorType: 'STAFF',
    fullName,
    phoneNumber: e164,
  });
  return { id, phone: e164, role, token };
}

async function unifiedOtpLogin(phone, deviceInstallation) {
  await resetTestOtpCooldown(phone);
  const reqRes = await api.post('/api/v1/auth/unified/otp/request').send({ mobileNumber: phone });
  assert.equal(reqRes.status, 200, JSON.stringify(reqRes.body));
  const otp = getCapturedTestOtp(phone, 'UNIFIED_AUTH');
  assert.ok(otp, 'OTP must be captured in test mode');
  return api.post('/api/v1/auth/unified/otp/verify').send({ mobileNumber: phone, otp, deviceInstallation });
}

describe('Prompt 2 — Super Admin hasOwnShop Configuration & Dairy Admin Buyer Registration', () => {
  it('1. Migration 082 catalog & least-privilege buyer-management permissions are properly scoped', () => {
    const entry = MIGRATION_MANIFEST.find((m) => m.version === '082');
    assert.ok(entry, 'Migration 082 must exist in MIGRATION_MANIFEST');
    assert.equal(entry.filename, '082_dairy_has_own_shop_and_buyer_audit.sql');
    assert.equal(entry.target, MigrationTarget.CONTROL_PLANE);

    const migrationsDir = resolveMigrationsDir();
    const validation = validateMigrationsDirectory(migrationsDir);
    assert.ok(validation.activeEntries >= 80, `Expected >= 80 active migrations, got ${validation.activeEntries}`);

    const sql = fs.readFileSync(path.join(migrationsDir, entry.filename), 'utf-8');
    assert.match(sql, /ADD COLUMN IF NOT EXISTS has_own_shop BOOLEAN NOT NULL DEFAULT FALSE/i);
    assert.match(sql, /'BUYER_CREATED'/);
    assert.match(sql, /'BUYER_SUSPENDED'/);
    assert.match(sql, /'BUYER_REACTIVATED'/);

    assert.ok(getDefaultPermissionsForRole('PRIMARY_DAIRY_ADMIN').includes('customers:buyer_manage'));
    assert.ok(getDefaultPermissionsForRole('DAIRY_OWNER').includes('customers:buyer_manage'));
    assert.ok(getDefaultPermissionsForRole('DAIRY_ADMIN').includes('customers:buyer_manage'));
    assert.equal(getDefaultPermissionsForRole('COLLECTION_OPERATOR').includes('customers:buyer_manage'), false);
    assert.equal(getDefaultPermissionsForRole('SUPERVISOR').includes('customers:buyer_manage'), false);
    assert.equal(getDefaultPermissionsForRole('ACCOUNTANT').includes('customers:buyer_manage'), false);
    assert.equal(getDefaultPermissionsForRole('INVENTORY_MANAGER').includes('customers:buyer_manage'), false);
    assert.equal(getDefaultPermissionsForRole('FARMER_CUSTOMER').includes('customers:buyer_manage'), false);
    assert.equal(getDefaultPermissionsForRole('MILK_BUYER').includes('customers:buyer_manage'), false);
  });

  it('2. Super Admin Create Dairy enforces explicit hasOwnShop YES/NO, persists atomically, exposes in list/detail, and defaults legacy dairies to false', async () => {
    const legacy = await seedIsolatedDairyTenant({ dairyName: 'Legacy Milk Co-op', dairyCode: 'LGCY' });
    const sa = await seedSuperAdmin(legacy.controlDb);

    // Existing dairy defaults safely to hasOwnShop = false
    const legacyDetail = await api
      .get(`/api/v1/dairies/${legacy.orgId}`)
      .set('Authorization', `Bearer ${sa.token}`);
    assert.equal(legacyDetail.status, 200);
    assert.equal(legacyDetail.body.data.hasOwnShop, false);

    // Missing hasOwnShop -> 400 SHOP_CONFIG_REQUIRED and zero partial dairy rows
    const missingName = `NoShopChoice-${Date.now()}`;
    const missingRes = await api
      .post('/api/v1/dairies')
      .set('Authorization', `Bearer ${sa.token}`)
      .send({
        name: missingName,
        businessPhone: '02347221100',
        businessEmail: `missing-${Date.now()}@test.local`,
        addressLine1: '10 Main Road',
        district: 'Sangli',
        state: 'Maharashtra',
        pincode: '416416',
        primaryAdminName: 'Admin Missing',
        primaryAdminMobile: randomMobile('98'),
      });
    assert.equal(missingRes.status, 400);
    assert.equal(missingRes.body.code, 'SHOP_CONFIG_REQUIRED');
    const leaked = await legacy.controlDb.query(`SELECT id FROM organizations WHERE name = $1;`, [missingName]);
    assert.equal(leaked.rows.length, 0, 'Failed validation must not create partial dairy');

    // Non-boolean hasOwnShop -> 400
    const badTypeRes = await api
      .post('/api/v1/dairies')
      .set('Authorization', `Bearer ${sa.token}`)
      .send({
        name: `BadShopType-${Date.now()}`,
        businessPhone: '02347221100',
        businessEmail: `badtype-${Date.now()}@test.local`,
        addressLine1: '10 Main Road',
        district: 'Sangli',
        state: 'Maharashtra',
        pincode: '416416',
        primaryAdminName: 'Admin Bad',
        primaryAdminMobile: randomMobile('97'),
        hasOwnShop: 'YES',
      });
    assert.equal(badTypeRes.status, 400);

    // Create Dairy with hasOwnShop = true (YES)
    const yesName = `OwnShopYes-${Date.now()}`;
    const yesRes = await api
      .post('/api/v1/dairies')
      .set('Authorization', `Bearer ${sa.token}`)
      .send({
        name: yesName,
        businessPhone: '02347221101',
        businessEmail: `yes-${Date.now()}@test.local`,
        addressLine1: '21 Dairy Road',
        district: 'Pune',
        state: 'Maharashtra',
        pincode: '411001',
        primaryAdminName: 'Admin Yes',
        primaryAdminMobile: randomMobile('96'),
        hasOwnShop: true,
      });
    assert.equal(yesRes.status, 201, JSON.stringify(yesRes.body));
    assert.equal(yesRes.body.data.dairy.hasOwnShop, true);
    const yesId = yesRes.body.data.dairy.id;

    // Create Dairy with hasOwnShop = false (NO)
    const noName = `OwnShopNo-${Date.now()}`;
    const noRes = await api
      .post('/api/v1/dairies')
      .set('Authorization', `Bearer ${sa.token}`)
      .send({
        name: noName,
        businessPhone: '02347221102',
        businessEmail: `no-${Date.now()}@test.local`,
        addressLine1: '22 Dairy Road',
        district: 'Satara',
        state: 'Maharashtra',
        pincode: '415001',
        primaryAdminName: 'Admin No',
        primaryAdminMobile: randomMobile('95'),
        hasOwnShop: false,
      });
    assert.equal(noRes.status, 201, JSON.stringify(noRes.body));
    assert.equal(noRes.body.data.dairy.hasOwnShop, false);
    const noId = noRes.body.data.dairy.id;

    // List & Detail retain exact persisted values
    const listRes = await api.get('/api/v1/dairies').set('Authorization', `Bearer ${sa.token}`);
    assert.equal(listRes.status, 200);
    const yesRow = listRes.body.data.find((d) => d.id === yesId);
    const noRow = listRes.body.data.find((d) => d.id === noId);
    assert.equal(yesRow?.hasOwnShop, true);
    assert.equal(noRow?.hasOwnShop, false);

    const yesDetail = await api.get(`/api/v1/dairies/${yesId}`).set('Authorization', `Bearer ${sa.token}`);
    assert.equal(yesDetail.body.data.hasOwnShop, true);
    const noDetail = await api.get(`/api/v1/dairies/${noId}`).set('Authorization', `Bearer ${sa.token}`);
    assert.equal(noDetail.body.data.hasOwnShop, false);

    // Dairy sales rates endpoint stays accessible regardless of hasOwnShop=false (milk sales unaffected!)
    const legacyAdminSalesRes = await api
      .get('/api/v1/sales/rates')
      .set('Authorization', `Bearer ${legacy.adminToken}`);
    assert.notEqual(legacyAdminSalesRes.status, 403, 'hasOwnShop=false must never block dairy milk sales');
  });

  it('3. Dairy Admin Buyer Registration covers new, Farmer, Staff, Farmer+Staff, multi-dairy, duplicate, validation, name isolation, and OTP truthfulness', async () => {
    const dairyA = await seedIsolatedDairyTenant({ dairyName: 'BuyerReg Dairy A', dairyCode: 'BRDA' });
    const dairyB = await seedIsolatedDairyTenant({ dairyName: 'BuyerReg Dairy B', dairyCode: 'BRDB' });

    // 3a. New mobile number -> 201, BUYER_CREATED audit, phoneVerified = false, NO tenant customers row
    const freshPhone = randomMobile('90');
    const createNew = await api
      .post('/api/v1/customers/buyers')
      .set('Authorization', `Bearer ${dairyA.adminToken}`)
      .send({ fullName: 'Sunita Fresh Buyer', mobileNumber: freshPhone });
    assert.equal(createNew.status, 201, JSON.stringify(createNew.body));
    assert.equal(createNew.body.action, 'BUYER_CREATED');
    assert.equal(createNew.body.isDuplicate, false);
    assert.equal(createNew.body.data.role, 'MILK_BUYER');
    assert.equal(createNew.body.data.phoneVerified, false);

    const identRow = await dairyA.controlDb.query(
      `SELECT phone_verified_at FROM global_customer_identities WHERE id = $1;`,
      [createNew.body.data.globalCustomerId]
    );
    assert.equal(identRow.rows[0].phone_verified_at, null, 'Admin entry must NEVER set phone_verified_at');

    const farmerCheck = await dairyA.tenantDb.query(
      `SELECT id FROM customers WHERE normalized_mobile_number = $1 OR normalized_mobile_number = $2;`,
      [`+91${freshPhone}`, freshPhone]
    );
    assert.equal(farmerCheck.rows.length, 0, 'Buyer registration must NOT create a Farmer customer record');

    // Forged JWT before OTP fails closed with PHONE_NOT_VERIFIED
    const preOtpJwt = tokenService.signToken({
      userId: createNew.body.data.id,
      buyerMembershipId: createNew.body.data.id,
      organizationId: dairyA.orgId,
      globalCustomerId: createNew.body.data.globalCustomerId,
      role: 'MILK_BUYER',
      actorType: 'CUSTOMER',
      tokenType: 'access',
    });
    const deniedPreOtp = await api.get('/api/v1/buyer/me').set('Authorization', `Bearer ${preOtpJwt}`);
    assert.equal(deniedPreOtp.status, 403);
    assert.equal(deniedPreOtp.body?.code || deniedPreOtp.body?.error?.code, 'PHONE_NOT_VERIFIED');

    // Now legitimate OTP verifies phone and routes DIRECT_BUYER_DASHBOARD
    const buyerOtpLogin = await unifiedOtpLogin(`+91${freshPhone}`, makeDevicePayload('fresh1'));
    assert.equal(buyerOtpLogin.status, 200);
    assert.equal(buyerOtpLogin.body.routingDecision, 'DIRECT_BUYER_DASHBOARD');
    assert.equal(buyerOtpLogin.body.role, 'MILK_BUYER');

    // 3b. Duplicate registration in SAME dairy -> 200 idempotent with exact clear message
    const dupRes = await api
      .post('/api/v1/customers/buyers')
      .set('Authorization', `Bearer ${dairyA.adminToken}`)
      .send({ fullName: 'Sunita Renamed Ignored', mobileNumber: freshPhone });
    assert.equal(dupRes.status, 200);
    assert.equal(dupRes.body.isDuplicate, true);
    assert.equal(dupRes.body.message, 'Buyer is already registered with this Dairy.');
    assert.equal(dupRes.body.data.id, createNew.body.data.id);

    // 3c. Same Buyer in ANOTHER Dairy -> independent membership, reuses global identity
    const otherDairyRes = await api
      .post('/api/v1/customers/buyers')
      .set('Authorization', `Bearer ${dairyB.adminToken}`)
      .send({ fullName: 'Sunita Dairy B Buyer', mobileNumber: freshPhone });
    assert.equal(otherDairyRes.status, 201);
    assert.equal(otherDairyRes.body.data.globalCustomerId, createNew.body.data.globalCustomerId);
    assert.notEqual(otherDairyRes.body.data.id, createNew.body.data.id);
    assert.equal(otherDairyRes.body.data.organizationId, dairyB.orgId);

    // 3d. Existing Farmer -> reused identity, Farmer profile/name/code intact, Buyer name isolated
    const farmer = await seedApprovedFarmer(dairyA, { fullName: 'Rahul Original Farmer', farmerCode: 'F-777' });
    const farmerAsBuyer = await api
      .post('/api/v1/customers/buyers')
      .set('Authorization', `Bearer ${dairyA.adminToken}`)
      .send({ fullName: 'Rahul Household Buyer', mobileNumber: farmer.phone });
    assert.equal(farmerAsBuyer.status, 201);
    assert.equal(farmerAsBuyer.body.data.globalCustomerId, farmer.globalId);
    assert.equal(farmerAsBuyer.body.data.displayName, 'Rahul Household Buyer');
    const farmerAfter = await dairyA.tenantDb.query(
      `SELECT full_name, farmer_code FROM customers WHERE id = $1;`,
      [farmer.customerId]
    );
    assert.equal(farmerAfter.rows[0].full_name, 'Rahul Original Farmer');
    assert.equal(farmerAfter.rows[0].farmer_code, 'F-777');

    // 3e. Existing Staff -> Staff record & user_role intact, OTP resolves both STAFF & BUYER
    const staffPhone = randomMobile('89');
    const staff = await seedStaffWithPhone(dairyA, {
      phone: staffPhone,
      role: 'COLLECTION_OPERATOR',
      fullName: 'Vikram Operator Name',
    });
    const staffAsBuyer = await api
      .post('/api/v1/customers/buyers')
      .set('Authorization', `Bearer ${dairyA.adminToken}`)
      .send({ fullName: 'Vikram Buyer Name', mobileNumber: staffPhone });
    assert.equal(staffAsBuyer.status, 201);
    const staffAfter = await dairyA.controlDb.query(
      `SELECT full_name, user_role FROM users WHERE id = $1;`,
      [staff.id]
    );
    assert.equal(staffAfter.rows[0].full_name, 'Vikram Operator Name');
    assert.equal(staffAfter.rows[0].user_role, 'COLLECTION_OPERATOR');
    const sbOtp = await unifiedOtpLogin(`+91${staffPhone}`, makeDevicePayload('sb2'));
    assert.equal(sbOtp.body.routingDecision, 'CONTEXT_CHOOSER');
    assert.deepEqual(sbOtp.body.contexts.map((c) => c.contextType).sort(), ['BUYER', 'STAFF']);

    // 3f. Existing Farmer + Staff + newly added Buyer -> all 3 contexts resolve
    await seedStaffWithPhone(dairyA, {
      phone: farmer.phone,
      role: 'SUPERVISOR',
      fullName: 'Rahul Supervisor',
    });
    const tripleOtp = await unifiedOtpLogin(farmer.phone, makeDevicePayload('trp2'));
    assert.equal(tripleOtp.body.routingDecision, 'CONTEXT_CHOOSER');
    assert.deepEqual(tripleOtp.body.contexts.map((c) => c.contextType).sort(), ['BUYER', 'FARMER', 'STAFF']);
  });

  it('4. Buyer API authorization, validation, cross-tenant protection, suspended dairy, suspend/reactivate, and audit trail', async () => {
    const dairyA = await seedIsolatedDairyTenant({ dairyName: 'Auth Dairy A', dairyCode: 'AUDA' });
    const dairyB = await seedIsolatedDairyTenant({ dairyName: 'Auth Dairy B', dairyCode: 'AUDB' });
    const sa = await seedSuperAdmin(dairyA.controlDb);
    const farmer = await seedApprovedFarmer(dairyA, { fullName: 'Farmer Auth Check' });
    const opStaff = await seedStaffWithPhone(dairyA, {
      phone: randomMobile('88'),
      role: 'COLLECTION_OPERATOR',
      fullName: 'Operator No Buyer Perm',
    });

    // Validation errors
    assert.equal(
      (await api.post('/api/v1/customers/buyers').set('Authorization', `Bearer ${dairyA.adminToken}`).send({ fullName: 'A', mobileNumber: randomMobile('87') })).status,
      400
    );
    assert.equal(
      (await api.post('/api/v1/customers/buyers').set('Authorization', `Bearer ${dairyA.adminToken}`).send({ fullName: 'Bad Phone', mobileNumber: '12345' })).status,
      400
    );

    // Unauthorized callers: Farmer, Staff without customers:buyer_manage, Super Admin
    assert.equal(
      (await api.post('/api/v1/customers/buyers').set('Authorization', `Bearer ${farmer.customerToken}`).send({ fullName: 'Nope', mobileNumber: randomMobile('87') })).status,
      403
    );
    assert.equal(
      (await api.post('/api/v1/customers/buyers').set('Authorization', `Bearer ${opStaff.token}`).send({ fullName: 'Nope', mobileNumber: randomMobile('87') })).status,
      403
    );
    assert.equal(
      (await api.post('/api/v1/customers/buyers').set('Authorization', `Bearer ${sa.token}`).send({ fullName: 'Nope', mobileNumber: randomMobile('87') })).status,
      403
    );

    // Cross-tenant override & role injection blocked
    assert.equal(
      (
        await api
          .post('/api/v1/customers/buyers')
          .set('Authorization', `Bearer ${dairyA.adminToken}`)
          .send({ fullName: 'Cross Org', mobileNumber: randomMobile('86'), organizationId: dairyB.orgId })
      ).status,
      403
    );
    assert.equal(
      (
        await api
          .post('/api/v1/customers/buyers')
          .set('Authorization', `Bearer ${dairyA.adminToken}`)
          .send({ fullName: 'Role Inject', mobileNumber: randomMobile('86'), role: 'DAIRY_ADMIN' })
      ).status,
      403
    );

    // Create Buyer in Dairy A, verify directory isolation, suspend, reactivate & audit
    const phone = randomMobile('85');
    const created = await api
      .post('/api/v1/customers/buyers')
      .set('Authorization', `Bearer ${dairyA.adminToken}`)
      .send({ fullName: 'Meena Lifecycle Buyer', mobileNumber: phone });
    assert.equal(created.status, 201);
    const buyerId = created.body.data.id;

    // Directory search in Dairy A finds Buyer; Dairy B sees ZERO
    const listA = await api.get(`/api/v1/customers/buyers?search=${phone.slice(-4)}`).set('Authorization', `Bearer ${dairyA.adminToken}`);
    assert.equal(listA.status, 200);
    assert.equal(listA.body.data.length, 1);
    const listB = await api.get('/api/v1/customers/buyers').set('Authorization', `Bearer ${dairyB.adminToken}`);
    assert.equal(listB.status, 200);
    assert.equal(listB.body.data.length, 0);

    // Cross-tenant detail/suspend blocked
    assert.equal((await api.get(`/api/v1/customers/buyers/${buyerId}`).set('Authorization', `Bearer ${dairyB.adminToken}`)).status, 403);
    assert.equal((await api.post(`/api/v1/customers/buyers/${buyerId}/suspend`).set('Authorization', `Bearer ${dairyB.adminToken}`)).status, 403);

    // Suspend & Reactivate
    const susp = await api
      .post(`/api/v1/customers/buyers/${buyerId}/suspend`)
      .set('Authorization', `Bearer ${dairyA.adminToken}`)
      .send({ reason: 'Reviewing account' });
    assert.equal(susp.status, 200);
    assert.equal(susp.body.data.membershipStatus, 'SUSPENDED');

    const react = await api
      .post(`/api/v1/customers/buyers/${buyerId}/reactivate`)
      .set('Authorization', `Bearer ${dairyA.adminToken}`)
      .send({ reason: 'Review complete' });
    assert.equal(react.status, 200);
    assert.equal(react.body.data.membershipStatus, 'ACTIVE');

    const detail = await api.get(`/api/v1/customers/buyers/${buyerId}`).set('Authorization', `Bearer ${dairyA.adminToken}`);
    assert.equal(detail.status, 200);
    const eventTypes = detail.body.data.auditEvents.map((e) => e.eventType);
    assert.ok(eventTypes.includes('BUYER_CREATED'));
    assert.ok(eventTypes.includes('BUYER_SUSPENDED'));
    assert.ok(eventTypes.includes('BUYER_REACTIVATED'));

    // Suspended dairy rejects Buyer registration
    await dairyA.controlDb.query(`UPDATE organizations SET status = 'SUSPENDED' WHERE id = $1;`, [dairyA.orgId]);
    const suspOrgRes = await api
      .post('/api/v1/customers/buyers')
      .set('Authorization', `Bearer ${dairyA.adminToken}`)
      .send({ fullName: 'Blocked Org', mobileNumber: randomMobile('84') });
    assert.equal(suspOrgRes.status, 403);
  });
});
