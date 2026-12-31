import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import {
  api,
  seedIsolatedDairyTenant,
  seedApprovedFarmer,
  tokenService,
} from './test-harness.mjs';
import {
  MIGRATION_MANIFEST,
  MigrationTarget,
  resolveMigrationsDir,
  validateMigrationsDirectory,
} from '@dfarm/database';
import { getDefaultPermissionsForRole } from '@dfarm/shared-types';
import { db as controlDb } from '../dist/infrastructure/database/PostgresPool.js';

const VALID_PNG_BASE64 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]).toString('base64');

async function seedPlatformUser(role, label) {
  const id = crypto.randomUUID();
  const phone = `+9199${Math.floor(10000000 + Math.random() * 89999999)}`;
  await controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, NULL, $2, $3, $4, $5, $6, $6, 'ACTIVE', NOW(), NOW());`,
    [id, `p3-${id.slice(0, 8)}`, label, `p3-${id.slice(0, 8)}@test.local`, phone, role]
  );
  const token = tokenService.signToken({
    userId: id,
    role,
    actorType: 'STAFF',
    fullName: label,
    phoneNumber: phone,
  });
  return { id, phone, token };
}

async function seedDairyAdmin(tenant, { role = 'DAIRY_ADMIN', name = 'Dairy Admin' } = {}) {
  const id = crypto.randomUUID();
  const phone = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, mobile_number, normalized_mobile_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $6, $6, $7, $7, 'ACTIVE', NOW(), NOW());`,
    [id, tenant.orgId, `stf-${id.slice(0, 8)}`, name, `stf-${id.slice(0, 8)}@test.local`, phone, role]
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
    fullName: name,
    phoneNumber: phone,
  });
  return { id, phone, token };
}

async function seedMilkBuyer(tenant) {
  const globalId = crypto.randomUUID();
  const memId = crypto.randomUUID();
  const phone = `+9197${Math.floor(10000000 + Math.random() * 89999999)}`;
  await tenant.controlDb.query(
    `INSERT INTO global_customer_identities (id, normalized_mobile_number, phone_verified_at)
     VALUES ($1, $2, NOW());`,
    [globalId, phone]
  );
  await tenant.controlDb.query(
    `INSERT INTO customer_buyer_memberships (id, global_customer_id, organization_id, display_name, membership_status)
     VALUES ($1, $2, $3, 'Test Buyer', 'ACTIVE');`,
    [memId, globalId, tenant.orgId]
  );
  const token = tokenService.signToken({
    userId: globalId,
    organizationId: tenant.orgId,
    role: 'MILK_BUYER',
    actorType: 'CUSTOMER',
    buyerMembershipId: memId,
    fullName: 'Test Buyer',
    phoneNumber: phone,
  });
  return { globalId, memId, phone, token };
}

async function seedMilkRatesAndTanks(tenant) {
  await tenant.tenantDb.query(
    `INSERT INTO dairy_sales_rate_configs (id, organization_id, center_id, milk_category, rate_per_liter, pricing_mode, version_number, is_active)
     VALUES ($1, $2, NULL, 'COW', 54.00, 'FLAT_PER_LITER', 1, TRUE),
            ($3, $2, NULL, 'BUFFALO', 68.00, 'FLAT_PER_LITER', 1, TRUE);`,
    [crypto.randomUUID(), tenant.orgId, crypto.randomUUID()]
  );
  await tenant.tenantDb.query(
    `INSERT INTO milk_tanks (id, organization_id, center_id, tank_code, tank_name, tank_type, milk_category, measurement_unit, capacity_quantity, current_quantity, held_quantity, is_active)
     VALUES ($1, $2, $3, 'T-COW', 'Cow Tank', 'CHILLER_VAT', 'COW', 'LITERS', 500, 120.5, 0, TRUE),
            ($4, $2, $3, 'T-BUF', 'Buffalo Tank', 'CHILLER_VAT', 'BUFFALO', 'LITERS', 500, 80.25, 0, TRUE);`,
    [crypto.randomUUID(), tenant.orgId, tenant.centerAId, crypto.randomUUID()]
  );
}

describe('Prompt 3 — Dairy Store, DFarm Central Store & Dairy Milk Offerings', () => {
  it('1. Registers migrations 083 (TENANT_OPERATIONAL) and 084 (CONTROL_PLANE) with least-privilege permissions', () => {
    const m083 = MIGRATION_MANIFEST.find((m) => m.version === '083');
    const m084 = MIGRATION_MANIFEST.find((m) => m.version === '084');
    const m087 = MIGRATION_MANIFEST.find((m) => m.version === '087');
    assert.ok(m083 && m083.target === MigrationTarget.TENANT_OPERATIONAL);
    assert.ok(m084 && m084.target === MigrationTarget.CONTROL_PLANE);
    assert.ok(m087 && m087.target === MigrationTarget.CONTROL_PLANE);

    const dir = resolveMigrationsDir(path.resolve(process.cwd()));
    const validated = validateMigrationsDirectory(dir);
    assert.equal(validated.quarantinedEntries, 1);
    assert.ok(validated.activeEntries >= 82);

    const adminPerms = getDefaultPermissionsForRole('DAIRY_ADMIN');
    assert.ok(adminPerms.includes('dairy_store:read') && adminPerms.includes('dairy_store:manage'));
    assert.ok(!adminPerms.includes('central_store:manage'));

    const opPerms = getDefaultPermissionsForRole('COLLECTION_OPERATOR');
    assert.ok(!opPerms.includes('dairy_store:manage') && !opPerms.includes('central_store:read'));

    const buyerPerms = getDefaultPermissionsForRole('MILK_BUYER');
    assert.ok(!buyerPerms.includes('dairy_store:manage') && !buyerPerms.includes('central_store:manage'));

    const platformOpPerms = getDefaultPermissionsForRole('PLATFORM_OPERATOR');
    assert.ok(platformOpPerms.includes('central_store:read'));
    assert.ok(!platformOpPerms.includes('central_store:manage'));

    const superPerms = getDefaultPermissionsForRole('SUPER_ADMIN');
    assert.ok(superPerms.includes('central_store:read') && superPerms.includes('central_store:manage'));
  });

  it('2. Enforces Dairy Store YES/NO gating, milk offerings parity, isolation, validation, concurrency & signed images', async () => {
    const yesA = await seedIsolatedDairyTenant('P3YESA');
    const yesB = await seedIsolatedDairyTenant('P3YESB');
    const noDairy = await seedIsolatedDairyTenant('P3NO');
    const suspendedDairy = await seedIsolatedDairyTenant('P3SUS');

    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id IN ($1, $2);`, [
      yesA.orgId,
      yesB.orgId,
    ]);
    await controlDb.query(`UPDATE organizations SET has_own_shop = FALSE, status = 'ACTIVE' WHERE id = $1;`, [
      noDairy.orgId,
    ]);
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'SUSPENDED' WHERE id = $1;`, [
      suspendedDairy.orgId,
    ]);

    await seedMilkRatesAndTanks(yesA);
    await seedMilkRatesAndTanks(noDairy);

    const adminYesA = await seedDairyAdmin(yesA, { name: 'Admin Yes A' });
    const operatorYesA = await seedDairyAdmin(yesA, { role: 'COLLECTION_OPERATOR', name: 'Op Yes A' });
    const adminYesB = await seedDairyAdmin(yesB, { name: 'Admin Yes B' });
    const adminNo = await seedDairyAdmin(noDairy, { name: 'Admin No' });
    const adminSuspended = await seedDairyAdmin(suspendedDairy, { name: 'Admin Sus' });
    const buyer = await seedMilkBuyer(yesA);
    const farmer = await seedApprovedFarmer(yesA);

    // Access check
    const accYes = await api.get('/api/v1/dairy-store/access').set('Authorization', `Bearer ${adminYesA.token}`);
    assert.equal(accYes.status, 200);
    assert.equal(accYes.body.data.hasOwnShop, true);
    assert.equal(accYes.body.data.canManage, true);

    const accNo = await api.get('/api/v1/dairy-store/access').set('Authorization', `Bearer ${adminNo.token}`);
    assert.equal(accNo.status, 200);
    assert.equal(accNo.body.data.hasOwnShop, false);
    assert.equal(accNo.body.data.canManage, false);

    // DAIRY_MILK offering projection works on BOTH YES and NO dairies
    const milkYes = await api.get('/api/v1/dairy-store/milk-offerings').set('Authorization', `Bearer ${adminYesA.token}`);
    assert.equal(milkYes.status, 200);
    assert.equal(milkYes.body.data.find((m) => m.milkCategory === 'COW').ratePerLiter, 54);
    assert.equal(milkYes.body.data.find((m) => m.milkCategory === 'COW').availableStockQuantity, 120.5);

    const milkNo = await api.get('/api/v1/dairy-store/milk-offerings').set('Authorization', `Bearer ${adminNo.token}`);
    assert.equal(milkNo.status, 200);
    const bufNo = milkNo.body.data.find((m) => m.milkCategory === 'BUFFALO');
    assert.equal(bufNo.ratePerLiter, 68);
    assert.equal(bufNo.alwaysDairyOffered, true);
    assert.equal(bufNo.fulfillmentOwner, 'DAIRY');

    // Create product on YES dairy
    const createRes = await api
      .post('/api/v1/dairy-store/products')
      .set('Authorization', `Bearer ${adminYesA.token}`)
      .send({
        name: 'Fresh Malai Paneer',
        sku: 'paneer-200g',
        sellingPrice: 95.5,
        unit: 'PACK',
        packSize: '200 g',
        openingStock: 20,
        lowStockThreshold: 5,
      });
    assert.equal(createRes.status, 201, JSON.stringify(createRes.body));
    const prodA = createRes.body.data;
    assert.equal(prodA.ownershipType, 'DAIRY_STORE');
    assert.equal(prodA.sku, 'PANEER-200G');
    assert.equal(prodA.version, 1);

    // NO dairy rejected on create & list
    const noCreate = await api
      .post('/api/v1/dairy-store/products')
      .set('Authorization', `Bearer ${adminNo.token}`)
      .send({ name: 'Curd', sku: 'CURD-1', sellingPrice: 25, unit: 'PACK' });
    assert.equal(noCreate.status, 403);
    assert.equal(noCreate.body?.code || noCreate.body?.error?.code, 'DAIRY_SHOP_NOT_ENABLED');

    const noList = await api.get('/api/v1/dairy-store/products').set('Authorization', `Bearer ${adminNo.token}`);
    assert.equal(noList.status, 403);

    // Forged hasOwnShop / ownershipType / sellerType rejected
    const forgedShop = await api
      .post('/api/v1/dairy-store/products')
      .set('Authorization', `Bearer ${adminNo.token}`)
      .send({ name: 'Fake', sku: 'FK-1', sellingPrice: 10, unit: 'PACK', hasOwnShop: true });
    assert.equal(forgedShop.status, 403);

    const forgedOwner = await api
      .post('/api/v1/dairy-store/products')
      .set('Authorization', `Bearer ${adminYesA.token}`)
      .send({ name: 'Fake2', sku: 'FK-2', sellingPrice: 10, unit: 'PACK', ownershipType: 'DFARM_STORE' });
    assert.equal(forgedOwner.status, 403);

    // Unauthorized staff, buyer, farmer, suspended dairy rejected
    for (const badToken of [operatorYesA.token, buyer.token, farmer.customerToken, adminSuspended.token]) {
      const r = await api
        .post('/api/v1/dairy-store/products')
        .set('Authorization', `Bearer ${badToken}`)
        .send({ name: 'Blocked', sku: 'BLK-1', sellingPrice: 10, unit: 'PACK' });
      assert.equal(r.status, 403, `Expected 403 for unauthorized actor, got ${r.status}`);
    }

    // Cross-tenant isolation (header override, read, update)
    const crossHdr = await api
      .get('/api/v1/dairy-store/products')
      .set('Authorization', `Bearer ${adminYesB.token}`)
      .set('x-organization-id', yesA.orgId);
    assert.equal(crossHdr.status, 403);

    const crossRead = await api
      .get(`/api/v1/dairy-store/products/${prodA.id}`)
      .set('Authorization', `Bearer ${adminYesB.token}`);
    assert.equal(crossRead.status, 404);

    const crossUpd = await api
      .patch(`/api/v1/dairy-store/products/${prodA.id}/price`)
      .set('Authorization', `Bearer ${adminYesB.token}`)
      .send({ sellingPrice: 1, expectedVersion: 1 });
    assert.equal(crossUpd.status, 404);

    // Duplicate SKU rejected in same dairy, allowed in another YES dairy
    const dupSku = await api
      .post('/api/v1/dairy-store/products')
      .set('Authorization', `Bearer ${adminYesA.token}`)
      .send({ name: 'Dup Paneer', sku: 'PANEER-200G', sellingPrice: 99, unit: 'PACK' });
    assert.equal(dupSku.status, 409);

    const sameSkuB = await api
      .post('/api/v1/dairy-store/products')
      .set('Authorization', `Bearer ${adminYesB.token}`)
      .send({ name: 'B Paneer', sku: 'PANEER-200G', sellingPrice: 110, unit: 'PACK', openingStock: 5 });
    assert.equal(sameSkuB.status, 201);

    // Invalid price, feed unit BAG, negative stock
    const badPrice = await api
      .post('/api/v1/dairy-store/products')
      .set('Authorization', `Bearer ${adminYesA.token}`)
      .send({ name: 'Bad', sku: 'BP-1', sellingPrice: -10, unit: 'PACK' });
    assert.equal(badPrice.status, 400);

    const badUnit = await api
      .post('/api/v1/dairy-store/products')
      .set('Authorization', `Bearer ${adminYesA.token}`)
      .send({ name: 'FeedBag', sku: 'BU-1', sellingPrice: 10, unit: 'BAG' });
    assert.equal(badUnit.status, 400);

    const negStock = await api
      .patch(`/api/v1/dairy-store/products/${prodA.id}/stock`)
      .set('Authorization', `Bearer ${adminYesA.token}`)
      .send({ mode: 'DELTA', quantity: -500, expectedVersion: 1 });
    assert.equal(negStock.status, 400);

    // Concurrent optimistic-locking stock updates (1 wins 200, 1 loses 409)
    const [s1, s2] = await Promise.all([
      api
        .patch(`/api/v1/dairy-store/products/${prodA.id}/stock`)
        .set('Authorization', `Bearer ${adminYesA.token}`)
        .send({ mode: 'DELTA', quantity: 5, expectedVersion: 1, reason: 'In A' }),
      api
        .patch(`/api/v1/dairy-store/products/${prodA.id}/stock`)
        .set('Authorization', `Bearer ${adminYesA.token}`)
        .send({ mode: 'DELTA', quantity: 7, expectedVersion: 1, reason: 'In B' }),
    ]);
    assert.deepEqual([s1.status, s2.status].sort((a, b) => a - b), [200, 409]);

    // Image validation & signed serving
    const badSvg = await api
      .post(`/api/v1/dairy-store/products/${prodA.id}/image`)
      .set('Authorization', `Bearer ${adminYesA.token}`)
      .send({ filename: 'x.svg', mimeType: 'image/svg+xml', contentBase64: Buffer.from('<svg/>').toString('base64') });
    assert.equal(badSvg.status, 400);

    const badMagic = await api
      .post(`/api/v1/dairy-store/products/${prodA.id}/image`)
      .set('Authorization', `Bearer ${adminYesA.token}`)
      .send({ filename: 'fake.png', mimeType: 'image/png', contentBase64: Buffer.from('not-png').toString('base64') });
    assert.equal(badMagic.status, 400);

    const goodImg = await api
      .post(`/api/v1/dairy-store/products/${prodA.id}/image`)
      .set('Authorization', `Bearer ${adminYesA.token}`)
      .send({ filename: 'paneer.png', mimeType: 'image/png', contentBase64: VALID_PNG_BASE64 });
    assert.equal(goodImg.status, 200);
    assert.equal(goodImg.body.data.hasImage, true);

    const signedGet = await api.get(goodImg.body.data.imageUrl);
    assert.equal(signedGet.status, 200);
    assert.equal(signedGet.headers['content-type'], 'image/png');

    const badTokenGet = await api.get(`${goodImg.body.data.imageUrl}bad`);
    assert.equal(badTokenGet.status, 403);

    // Soft deactivate (record preserved)
    const deact = await api
      .patch(`/api/v1/dairy-store/products/${prodA.id}/status`)
      .set('Authorization', `Bearer ${adminYesA.token}`)
      .send({ isActive: false });
    assert.equal(deact.status, 200);
    assert.equal(deact.body.data.isActive, false);

    // Movement ledger recorded
    const movRes = await api
      .get(`/api/v1/dairy-store/products/${prodA.id}/movements`)
      .set('Authorization', `Bearer ${adminYesA.token}`);
    assert.equal(movRes.status, 200);
    assert.ok(movRes.body.data.length >= 2);
  });

  it('3. Enforces DFarm Central Store platform ownership, read/write separation, concurrency & signed images', async () => {
    const dairy = await seedIsolatedDairyTenant('P3CEN');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id = $1;`, [dairy.orgId]);
    const dairyAdmin = await seedDairyAdmin(dairy);
    const buyer = await seedMilkBuyer(dairy);
    const farmer = await seedApprovedFarmer(dairy);
    const superAdmin = await seedPlatformUser('SUPER_ADMIN', 'Central Super Admin');
    const platformOp = await seedPlatformUser('PLATFORM_OPERATOR', 'Central Platform Op');

    // Create Dairy Store product first to verify central changes never touch it
    const dProdRes = await api
      .post('/api/v1/dairy-store/products')
      .set('Authorization', `Bearer ${dairyAdmin.token}`)
      .send({ name: 'Local Curd', sku: 'LOCAL-CURD-1', sellingPrice: 40, unit: 'PACK', openingStock: 10 });
    assert.equal(dProdRes.status, 201);
    const dProd = dProdRes.body.data;

    // Super Admin creates central product
    const cCreate = await api
      .post('/api/v1/platform/central-store/products')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({
        name: 'DFarm Pure Cow Ghee',
        sku: 'dfarm-ghee-500ml',
        sellingPrice: 640,
        unit: 'JAR',
        packSize: '500 ml',
        openingStock: 100,
        lowStockThreshold: 15,
        visibilityStatus: 'VISIBLE',
      });
    assert.equal(cCreate.status, 201, JSON.stringify(cCreate.body));
    const cProd = cCreate.body.data;
    assert.equal(cProd.ownershipType, 'DFARM_STORE');
    assert.equal(cProd.locationCode, 'DFARM_CENTRAL_WAREHOUSE');
    assert.equal(cProd.sku, 'DFARM-GHEE-500ML');

    // PLATFORM_OPERATOR read-only
    const opRead = await api
      .get('/api/v1/platform/central-store/products')
      .set('Authorization', `Bearer ${platformOp.token}`);
    assert.equal(opRead.status, 200);
    const opWrite = await api
      .post('/api/v1/platform/central-store/products')
      .set('Authorization', `Bearer ${platformOp.token}`)
      .send({ name: 'Denied', sku: 'OP-DENY', sellingPrice: 10, unit: 'PACK' });
    assert.equal(opWrite.status, 403);

    // Dairy Admin, Buyer, Farmer strictly blocked
    for (const badToken of [dairyAdmin.token, buyer.token, farmer.customerToken]) {
      const r = await api
        .get('/api/v1/platform/central-store/products')
        .set('Authorization', `Bearer ${badToken}`);
      assert.equal(r.status, 403);
    }

    // Forged organizationId rejected
    const forgedOrg = await api
      .post('/api/v1/platform/central-store/products')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ name: 'Bad', sku: 'BAD-ORG', sellingPrice: 50, unit: 'PACK', organizationId: dairy.orgId });
    assert.equal(forgedOrg.status, 403);

    // Concurrent stock updates on central store
    const [cs1, cs2] = await Promise.all([
      api
        .patch(`/api/v1/platform/central-store/products/${cProd.id}/stock`)
        .set('Authorization', `Bearer ${superAdmin.token}`)
        .send({ mode: 'DELTA', quantity: 25, expectedVersion: 1, reason: 'In 1' }),
      api
        .patch(`/api/v1/platform/central-store/products/${cProd.id}/stock`)
        .set('Authorization', `Bearer ${superAdmin.token}`)
        .send({ mode: 'DELTA', quantity: 10, expectedVersion: 1, reason: 'In 2' }),
    ]);
    assert.deepEqual([cs1.status, cs2.status].sort((a, b) => a - b), [200, 409]);

    // Visibility toggle + verify Dairy Store product untouched
    const vis = await api
      .patch(`/api/v1/platform/central-store/products/${cProd.id}/visibility`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ visibilityStatus: 'HIDDEN' });
    assert.equal(vis.status, 200);
    assert.equal(vis.body.data.visibilityStatus, 'HIDDEN');

    const dairyCheck = await api
      .get(`/api/v1/dairy-store/products/${dProd.id}`)
      .set('Authorization', `Bearer ${dairyAdmin.token}`);
    assert.equal(dairyCheck.status, 200);
    assert.equal(dairyCheck.body.data.sellingPrice, 40);

    // Image upload + signed serving
    const cImg = await api
      .post(`/api/v1/platform/central-store/products/${cProd.id}/image`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ filename: 'ghee.png', mimeType: 'image/png', contentBase64: VALID_PNG_BASE64 });
    assert.equal(cImg.status, 200);
    const cSigned = await api.get(cImg.body.data.imageUrl);
    assert.equal(cSigned.status, 200);

    // Verify central_store_products has NO organization_id column
    const cols = await controlDb.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'central_store_products';`
    );
    const colNames = cols.rows.map((r) => String(r.column_name).toLowerCase());
    assert.ok(!colNames.includes('organization_id'), 'central_store_products must not have organization_id');
  });

  it('4. Restricts category management + images strictly to Super Admin and syncs categories into Dairy Store', async () => {
    const dairy = await seedIsolatedDairyTenant('P3CAT');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id = $1;`, [dairy.orgId]);
    const dairyAdmin = await seedDairyAdmin(dairy);
    const buyer = await seedMilkBuyer(dairy);
    const farmer = await seedApprovedFarmer(dairy);
    const superAdmin = await seedPlatformUser('SUPER_ADMIN', 'Cat Super Admin');
    const platformOp = await seedPlatformUser('PLATFORM_OPERATOR', 'Cat Platform Op');

    // Dairy Admin CANNOT create or update categories (Super Admin only)
    const dairyCatCreate = await api
      .post('/api/v1/dairy-store/categories')
      .set('Authorization', `Bearer ${dairyAdmin.token}`)
      .send({ name: 'Unauthorized Dairy Cat' });
    assert.equal(dairyCatCreate.status, 403);
    assert.equal(dairyCatCreate.body?.code || dairyCatCreate.body?.error?.code, 'SUPER_ADMIN_CATEGORY_ONLY');

    const dairyCatPatch = await api
      .patch(`/api/v1/dairy-store/categories/${crypto.randomUUID()}`)
      .set('Authorization', `Bearer ${dairyAdmin.token}`)
      .send({ name: 'Renamed' });
    assert.equal(dairyCatPatch.status, 403);
    assert.equal(dairyCatPatch.body?.code || dairyCatPatch.body?.error?.code, 'SUPER_ADMIN_CATEGORY_ONLY');

    // Super Admin creates a custom category
    const catCreate = await api
      .post('/api/v1/platform/central-store/categories')
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ name: 'Artisan Sweets', description: 'Traditional dairy sweets', sortOrder: 12 });
    assert.equal(catCreate.status, 201, JSON.stringify(catCreate.body));
    const cat = catCreate.body.data;
    assert.equal(cat.hasImage, false);
    assert.equal(cat.imageUrl, null);

    // Reject unauthorized actors on central category write + image upload
    for (const badToken of [dairyAdmin.token, platformOp.token, buyer.token, farmer.customerToken]) {
      const r1 = await api
        .post('/api/v1/platform/central-store/categories')
        .set('Authorization', `Bearer ${badToken}`)
        .send({ name: 'Blocked Cat' });
      assert.equal(r1.status, 403);

      const r2 = await api
        .post(`/api/v1/platform/central-store/categories/${cat.id}/image`)
        .set('Authorization', `Bearer ${badToken}`)
        .send({ filename: 'cat.png', mimeType: 'image/png', contentBase64: VALID_PNG_BASE64 });
      assert.equal(r2.status, 403);
    }

    // Reject invalid SVG / spoofed PNG magic bytes
    const badSvg = await api
      .post(`/api/v1/platform/central-store/categories/${cat.id}/image`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ filename: 'x.svg', mimeType: 'image/svg+xml', contentBase64: Buffer.from('<svg/>').toString('base64') });
    assert.equal(badSvg.status, 400);

    const badMagic = await api
      .post(`/api/v1/platform/central-store/categories/${cat.id}/image`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ filename: 'fake.png', mimeType: 'image/png', contentBase64: Buffer.from('not-a-png').toString('base64') });
    assert.equal(badMagic.status, 400);

    // Super Admin uploads valid PNG category image and serves signed binary
    const catImgRes = await api
      .post(`/api/v1/platform/central-store/categories/${cat.id}/image`)
      .set('Authorization', `Bearer ${superAdmin.token}`)
      .send({ filename: 'sweets.png', mimeType: 'image/png', contentBase64: VALID_PNG_BASE64 });
    assert.equal(catImgRes.status, 200, JSON.stringify(catImgRes.body));
    assert.equal(catImgRes.body.data.hasImage, true);
    assert.ok(String(catImgRes.body.data.imageUrl || '').includes('/category-images/'));

    const signedCatGet = await api.get(catImgRes.body.data.imageUrl);
    assert.equal(signedCatGet.status, 200);
    assert.equal(signedCatGet.headers['content-type'], 'image/png');

    const badTokenCatGet = await api.get(`${catImgRes.body.data.imageUrl}tampered`);
    assert.equal(badTokenCatGet.status, 403);

    // Dairy Admin reads synced Super Admin categories (with signed image URL) and assigns a product
    const dairyCatsRes = await api
      .get('/api/v1/dairy-store/categories')
      .set('Authorization', `Bearer ${dairyAdmin.token}`);
    assert.equal(dairyCatsRes.status, 200);
    const syncedSweets = dairyCatsRes.body.data.find((c) => c.slug === cat.slug);
    assert.ok(syncedSweets, 'Dairy Admin must see Super Admin category');
    assert.equal(syncedSweets.hasImage, true);
    assert.ok(String(syncedSweets.imageUrl || '').includes('/category-images/'));

    const dsProd = await api
      .post('/api/v1/dairy-store/products')
      .set('Authorization', `Bearer ${dairyAdmin.token}`)
      .send({
        name: 'Fresh Pedha Box',
        sku: 'PEDHA-500G',
        categoryId: cat.id,
        sellingPrice: 320,
        unit: 'PACK',
        openingStock: 10,
      });
    assert.equal(dsProd.status, 201, JSON.stringify(dsProd.body));
    assert.equal(dsProd.body.data.categoryName, 'Artisan Sweets');
  });
});
