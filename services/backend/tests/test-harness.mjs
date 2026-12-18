import crypto from 'node:crypto';
import request from 'supertest';

// Configure strict offline pg-mem isolation before importing dist modules.
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.REQUIRE_REAL_POSTGRES = '0';
process.env.CENTRAL_DATABASE_URL = 'postgres://user:pass@127.0.0.1:59999/offline_test';
process.env.DATABASE_URL = 'postgres://user:pass@127.0.0.1:59999/offline_test';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://offline-test-project.supabase.co';
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'test-anon-key-0123456789abcdef0123456789abcdef';
process.env.SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-service-role-key-0123456789abcdef0123456789abcdef';
process.env.JWT_SECRET =
  process.env.JWT_SECRET || `test-jwt-${crypto.randomBytes(24).toString('hex')}`;
process.env.TENANT_DB_ENCRYPTION_KEY =
  process.env.TENANT_DB_ENCRYPTION_KEY || `test-tdb-${crypto.randomBytes(24).toString('hex')}`;
process.env.DATA_ENCRYPTION_KEY_HEX =
  process.env.DATA_ENCRYPTION_KEY_HEX || crypto.randomBytes(32).toString('hex');
process.env.OFFLINE_LEASE_SIGNING_KEY =
  process.env.OFFLINE_LEASE_SIGNING_KEY || `test-lease-${crypto.randomBytes(24).toString('hex')}`;

const [{ createApp }, { tenantDbManager }, { HmacJwtTokenService }, { getServerNow, setTestClockNow, clearTestClockNow, withTestClock }, { doveOtpService }] = await Promise.all([
  import('../dist/app.js'),
  import('../dist/infrastructure/database/TenantDatabaseManager.js'),
  import('../dist/infrastructure/security/HmacJwtTokenService.js'),
  import('../dist/shared/time/serverClock.js'),
  import('../dist/infrastructure/otp/DoveOtpService.js'),
]);

export { setTestClockNow, clearTestClockNow, withTestClock };
export function getServerClockNow() {
  return getServerNow();
}
export function getCapturedTestOtp(phone, purpose) {
  return doveOtpService.getTestCapturedOtp(phone, purpose);
}
export function resetTestOtpCooldown(phone) {
  return doveOtpService.resetCooldown(phone);
}

export const app = createApp();
export const api = request(app);
export const tokenService = new HmacJwtTokenService();

export async function seedIsolatedDairyTenant({
  dairyCode = `DFTST${Math.floor(10000 + Math.random() * 89999)}`,
  dairyName = 'DFarm Test Cooperative',
  adminRole = 'DAIRY_ADMIN',
} = {}) {
  const controlDb = tenantDbManager.getControlPlaneDb();
  const orgId = crypto.randomUUID();
  const centerAId = crypto.randomUUID();
  const centerBId = crypto.randomUUID();
  const adminId = crypto.randomUUID();
  const operatorId = crypto.randomUUID();
  const adminPhone = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
  const opPhone = `+9197${Math.floor(10000000 + Math.random() * 89999999)}`;

  await controlDb.query(
    `INSERT INTO organizations (id, name, code, status, created_at, updated_at)
     VALUES ($1, $2, $3, 'ACTIVE', NOW(), NOW());`,
    [orgId, dairyName, dairyCode]
  );

  await controlDb.query(
    `INSERT INTO dairy_centers (
       id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status, created_at, updated_at
     ) VALUES
       ($1, $2, 'CTR-A', 'Main Collection Center', '12 Dairy Road', 'Anand', 'Anand', 'Gujarat', '388001', $3, 'ACTIVE', NOW(), NOW()),
       ($4, $2, 'CTR-B', 'North Sub-Center', '18 Milk Way', 'Nadiad', 'Kheda', 'Gujarat', '387001', $3, 'ACTIVE', NOW(), NOW());`,
    [centerAId, orgId, adminPhone, centerBId]
  );

  await controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, 'Test Primary Admin', $4, $5, $6, $6, 'ACTIVE', NOW(), NOW()),
            ($7, $2, $8, 'Test Center Operator', $9, $10, 'COLLECTION_OPERATOR', 'COLLECTION_OPERATOR', 'ACTIVE', NOW(), NOW());`,
    [
      adminId,
      orgId,
      `admin-${dairyCode.toLowerCase()}`,
      `admin-${dairyCode.toLowerCase()}@test.local`,
      adminPhone,
      adminRole,
      operatorId,
      `op-${dairyCode.toLowerCase()}`,
      `op-${dairyCode.toLowerCase()}@test.local`,
      opPhone,
    ]
  );

  await controlDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW()),
            ($4, $5, $3, TRUE, NOW());`,
    [crypto.randomUUID(), adminId, centerAId, crypto.randomUUID(), operatorId]
  );

  await tenantDbManager.provisionTenantDatabase({
    dairyId: orgId,
    dairyCode,
    dairyName,
  });

  const tenantDb = await tenantDbManager.getStrictTenantDb(orgId);

  await tenantDb.query(
    `INSERT INTO organizations (id, name, code, status, created_at, updated_at)
     VALUES ($1, $2, $3, 'ACTIVE', NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [orgId, dairyName, dairyCode]
  );

  await tenantDb.query(
    `INSERT INTO dairy_centers (
       id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status, created_at, updated_at
     ) VALUES
       ($1, $2, 'CTR-A', 'Main Collection Center', '12 Dairy Road', 'Anand', 'Anand', 'Gujarat', '388001', $3, 'ACTIVE', NOW(), NOW()),
       ($4, $2, 'CTR-B', 'North Sub-Center', '18 Milk Way', 'Nadiad', 'Kheda', 'Gujarat', '387001', $3, 'ACTIVE', NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [centerAId, orgId, adminPhone, centerBId]
  );

  await tenantDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
     VALUES ($1, $2, $3, 'Test Primary Admin', $4, $5, $6, 'ACTIVE', NOW(), NOW()),
            ($7, $2, $8, 'Test Center Operator', $9, $10, 'COLLECTION_OPERATOR', 'ACTIVE', NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [
      adminId,
      orgId,
      `admin-${dairyCode.toLowerCase()}`,
      `admin-${dairyCode.toLowerCase()}@test.local`,
      adminPhone,
      adminRole,
      operatorId,
      `op-${dairyCode.toLowerCase()}`,
      `op-${dairyCode.toLowerCase()}@test.local`,
      opPhone,
    ]
  );

  await tenantDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW()),
            ($4, $5, $3, TRUE, NOW())
     ON CONFLICT (user_id, center_id) DO NOTHING;`,
    [crypto.randomUUID(), adminId, centerAId, crypto.randomUUID(), operatorId]
  );

  const adminToken = tokenService.signToken({
    userId: adminId,
    organizationId: orgId,
    centerId: centerAId,
    role: adminRole,
    actorType: 'STAFF',
    fullName: 'Test Primary Admin',
    phoneNumber: adminPhone,
  });

  const operatorToken = tokenService.signToken({
    userId: operatorId,
    organizationId: orgId,
    centerId: centerAId,
    role: 'COLLECTION_OPERATOR',
    actorType: 'STAFF',
    fullName: 'Test Center Operator',
    phoneNumber: opPhone,
    deviceId: 'KIOSK-TEST-01',
  });

  return {
    orgId,
    dairyCode,
    dairyName,
    centerAId,
    centerBId,
    adminId,
    operatorId,
    adminToken,
    operatorToken,
    controlDb,
    tenantDb,
  };
}

export async function seedApprovedFarmer(tenant, {
  farmerCode = `F-${Math.floor(1000 + Math.random() * 8999)}`,
  fullName = 'Ramesh Kumar',
  phone = `+9196${Math.floor(10000000 + Math.random() * 89999999)}`,
  centerId = tenant.centerAId,
  milkCategory = 'COW',
  registrationStatus = 'APPROVED',
  status = 'ACTIVE',
  isDeleted = false,
} = {}) {
  const customerId = crypto.randomUUID();
  const normalizedPhone = phone.replace(/[^\d]/g, '').slice(-10);
  const globalId = crypto.randomUUID();

  await tenant.controlDb.query(
    `INSERT INTO global_customer_identities (id, normalized_mobile_number, phone_verified_at, created_at, updated_at)
     VALUES ($1, $2, NOW(), NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [globalId, normalizedPhone]
  );

  await tenant.controlDb.query(
    `INSERT INTO customer_dairy_memberships (
       id, global_customer_id, organization_id, tenant_customer_id, farmer_code, customer_name,
       membership_status, dairy_name, dairy_code, center_id, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [
      crypto.randomUUID(),
      globalId,
      tenant.orgId,
      customerId,
      farmerCode,
      fullName,
      registrationStatus === 'APPROVED' && status === 'ACTIVE' ? 'APPROVED' : 'PENDING_APPROVAL',
      tenant.dairyName,
      tenant.dairyCode,
      centerId,
    ]
  );

  await tenant.controlDb.query(
    `INSERT INTO customer_tenant_lookup (customer_id, organization_id, normalized_mobile_number)
     VALUES ($1, $2, $3)
     ON CONFLICT (customer_id) DO NOTHING;`,
    [customerId, tenant.orgId, normalizedPhone]
  );

  await tenant.tenantDb.query(
    `INSERT INTO customers (
       id, organization_id, global_customer_id, farmer_code, full_name,
       normalized_mobile_number, primary_center_id, registration_status, status,
       is_deleted, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW());`,
    [
      customerId,
      tenant.orgId,
      globalId,
      farmerCode,
      fullName,
      normalizedPhone,
      centerId,
      registrationStatus,
      status,
      isDeleted,
    ]
  );

  await tenant.tenantDb.query(
    `INSERT INTO customer_milk_categories (id, customer_id, milk_category, is_authorized, authorized_at, authorized_by)
     VALUES ($1, $2, $3, TRUE, NOW(), $4)
     ON CONFLICT (customer_id, milk_category) DO NOTHING;`,
    [crypto.randomUUID(), customerId, milkCategory, tenant.adminId]
  );

  await tenant.tenantDb.query(
    `INSERT INTO customer_ledger_accounts (id, organization_id, customer_id, current_balance, updated_at)
     VALUES ($1, $2, $3, 0.00, NOW())
     ON CONFLICT (customer_id) DO NOTHING;`,
    [crypto.randomUUID(), tenant.orgId, customerId]
  );

  const customerToken = tokenService.signToken({
    userId: customerId,
    organizationId: tenant.orgId,
    centerId,
    globalCustomerId: globalId,
    role: 'FARMER_CUSTOMER',
    actorType: 'CUSTOMER',
    fullName,
    phoneNumber: phone,
  });

  return { customerId, globalId, farmerCode, fullName, phone, normalizedPhone, customerToken };
}
