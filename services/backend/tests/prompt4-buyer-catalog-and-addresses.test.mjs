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
import { db as controlDb } from '../dist/infrastructure/database/PostgresPool.js';

async function seedPlatformAdmin() {
  const id = crypto.randomUUID();
  const phone = `+9199${Math.floor(10000000 + Math.random() * 89999999)}`;
  await controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, NULL, $2, 'P4 Super Admin', $3, $4, 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE', NOW(), NOW());`,
    [id, `p4sa-${id.slice(0, 8)}`, `p4sa-${id.slice(0, 8)}@test.local`, phone]
  );
  return tokenService.signToken({ userId: id, role: 'SUPER_ADMIN', actorType: 'STAFF', phoneNumber: phone });
}

async function seedDairyAdmin(tenant) {
  const id = crypto.randomUUID();
  const phone = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, mobile_number, normalized_mobile_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, 'P4 Admin', $4, $5, $5, $5, 'DAIRY_ADMIN', 'DAIRY_ADMIN', 'ACTIVE', NOW(), NOW());`,
    [id, tenant.orgId, `p4adm-${id.slice(0, 8)}`, `p4adm-${id.slice(0, 8)}@test.local`, phone]
  );
  await tenant.controlDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW());`,
    [crypto.randomUUID(), id, tenant.centerAId]
  );
  return tokenService.signToken({
    userId: id,
    organizationId: tenant.orgId,
    centerId: tenant.centerAId,
    role: 'DAIRY_ADMIN',
    actorType: 'STAFF',
    phoneNumber: phone,
  });
}

async function seedBuyer(tenant, name = 'Buyer One') {
  const globalId = crypto.randomUUID();
  const memId = crypto.randomUUID();
  const phone = `+9197${Math.floor(10000000 + Math.random() * 89999999)}`;
  await controlDb.query(
    `INSERT INTO global_customer_identities (id, normalized_mobile_number, phone_verified_at)
     VALUES ($1, $2, NOW());`,
    [globalId, phone]
  );
  await controlDb.query(
    `INSERT INTO customer_buyer_memberships (id, global_customer_id, organization_id, display_name, membership_status)
     VALUES ($1, $2, $3, $4, 'ACTIVE');`,
    [memId, globalId, tenant.orgId, name]
  );
  const token = tokenService.signToken({
    userId: globalId,
    organizationId: tenant.orgId,
    role: 'MILK_BUYER',
    actorType: 'CUSTOMER',
    buyerMembershipId: memId,
    fullName: name,
    phoneNumber: phone,
  });
  return { globalId, memId, phone, token };
}

async function seedMilk(tenant) {
  await tenant.tenantDb.query(
    `INSERT INTO dairy_sales_rate_configs (id, organization_id, center_id, milk_category, rate_per_liter, pricing_mode, version_number, is_active)
     VALUES ($1, $2, NULL, 'COW', 56.00, 'FLAT_PER_LITER', 1, TRUE),
            ($3, $2, NULL, 'BUFFALO', 70.00, 'FLAT_PER_LITER', 1, TRUE);`,
    [crypto.randomUUID(), tenant.orgId, crypto.randomUUID()]
  );
  await tenant.tenantDb.query(
    `INSERT INTO milk_tanks (id, organization_id, center_id, tank_code, tank_name, tank_type, milk_category, measurement_unit, capacity_quantity, current_quantity, held_quantity, is_active)
     VALUES ($1, $2, $3, 'T-COW', 'Cow Tank', 'CHILLER_VAT', 'COW', 'LITERS', 500, 100, 0, TRUE),
            ($4, $2, $3, 'T-BUF', 'Buffalo Tank', 'CHILLER_VAT', 'BUFFALO', 'LITERS', 500, 60, 0, TRUE);`,
    [crypto.randomUUID(), tenant.orgId, tenant.centerAId, crypto.randomUUID()]
  );
}

describe('Prompt 4 — Buyer Catalogue Browsing, Cart Refresh & Delivery Addresses', () => {
  it('1. Registers migration 085 (CONTROL_PLANE) cleanly', () => {
    const m085 = MIGRATION_MANIFEST.find((m) => m.version === '085');
    assert.ok(m085 && m085.target === MigrationTarget.CONTROL_PLANE);
    const dir = resolveMigrationsDir(path.resolve(process.cwd()));
    const validated = validateMigrationsDirectory(dir);
    assert.equal(validated.quarantinedEntries, 1);
    assert.ok(validated.activeEntries >= 83);
  });

  it('2. Serves source-separated catalogues respecting hasOwnShop, visibility, tenant isolation & read-only cart refresh', async () => {
    const yesA = await seedIsolatedDairyTenant('P4YESA');
    const yesB = await seedIsolatedDairyTenant('P4YESB');
    const noDairy = await seedIsolatedDairyTenant('P4NO');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id IN ($1, $2);`, [yesA.orgId, yesB.orgId]);
    await controlDb.query(`UPDATE organizations SET has_own_shop = FALSE, status = 'ACTIVE' WHERE id = $1;`, [noDairy.orgId]);

    await seedMilk(yesA);
    await seedMilk(noDairy);

    const saToken = await seedPlatformAdmin();
    const adminA = await seedDairyAdmin(yesA);
    const adminB = await seedDairyAdmin(yesB);
    const buyerA = await seedBuyer(yesA, 'Buyer A');
    const buyerB = await seedBuyer(yesB, 'Buyer B');
    const buyerNo = await seedBuyer(noDairy, 'Buyer No Shop');
    const farmerA = await seedApprovedFarmer(yesA);

    // Seed Dairy A products: 1 active+available, 1 inactive, 1 unavailable
    const pActiveA = (
      await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${adminA}`).send({
        name: 'Dairy A Malai Paneer', sku: 'A-PAN-1', sellingPrice: 100, unit: 'PACK', openingStock: 10,
      })
    ).body.data;
    await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${adminA}`).send({
      name: 'Dairy A Hidden Curd', sku: 'A-CURD-INACT', sellingPrice: 40, unit: 'PACK', openingStock: 5, isActive: false,
    });
    await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${adminA}`).send({
      name: 'Dairy A Unavail Butter', sku: 'A-BUT-UNAV', sellingPrice: 60, unit: 'PACK', openingStock: 5, availabilityStatus: 'UNAVAILABLE',
    });

    // Seed Dairy B product (must NEVER leak to Buyer A)
    const pDairyB = (
      await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${adminB}`).send({
        name: 'Dairy B Secret Lassi', sku: 'B-LAS-1', sellingPrice: 35, unit: 'BOTTLE', openingStock: 15,
      })
    ).body.data;

    // Seed Central Store products: 1 VISIBLE, 1 HIDDEN
    const cVisible = (
      await api.post('/api/v1/platform/central-store/products').set('Authorization', `Bearer ${saToken}`).send({
        name: 'DFarm Central Cow Ghee', sku: 'C-GHEE-1', sellingPrice: 650, unit: 'JAR', openingStock: 25, visibilityStatus: 'VISIBLE',
      })
    ).body.data;
    await api.post('/api/v1/platform/central-store/products').set('Authorization', `Bearer ${saToken}`).send({
      name: 'DFarm Secret Draft', sku: 'C-HID-1', sellingPrice: 99, unit: 'PACK', openingStock: 5, visibilityStatus: 'HIDDEN',
    });

    // YES Dairy Buyer home catalogue
    const homeA = await api.get('/api/v1/buyer/catalog/home').set('Authorization', `Bearer ${buyerA.token}`);
    assert.equal(homeA.status, 200);
    assert.equal(homeA.body.data.banners.length, 0);
    assert.equal(homeA.body.data.deliveryNotice, 'Delivery availability will be confirmed at checkout.');
    assert.equal(homeA.body.data.dairyMilk.length, 2);
    assert.equal(homeA.body.data.dairyMilk.find((m) => m.milkCategory === 'COW').sellingPrice, 56);
    assert.equal(homeA.body.data.dairyStore.enabled, true);
    assert.equal(homeA.body.data.dairyStore.products.length, 1);
    assert.equal(homeA.body.data.dairyStore.products[0].id, pActiveA.id);
    assert.equal(homeA.body.data.centralStore.products.some((p) => p.id === cVisible.id), true);
    assert.equal(homeA.body.data.centralStore.products.some((p) => p.sku === 'C-HID-1'), false);
    assert.equal(homeA.body.data.centralStore.products.find((p) => p.id === cVisible.id).sellerName, 'DFarm Central Store');

    // NO Dairy Buyer home catalogue: Milk + Central visible; Dairy Store disabled & rejected on direct endpoints
    const homeNo = await api.get('/api/v1/buyer/catalog/home').set('Authorization', `Bearer ${buyerNo.token}`);
    assert.equal(homeNo.status, 200);
    assert.equal(homeNo.body.data.dairyMilk.length, 2);
    assert.equal(homeNo.body.data.dairyStore.enabled, false);
    assert.equal(homeNo.body.data.dairyStore.products.length, 0);
    assert.equal(homeNo.body.data.centralStore.products.some((p) => p.id === cVisible.id), true);

    const noStoreApi = await api.get('/api/v1/buyer/catalog/dairy-store').set('Authorization', `Bearer ${buyerNo.token}`);
    assert.equal(noStoreApi.status, 403);
    assert.equal(noStoreApi.body?.code || noStoreApi.body?.error?.code, 'DAIRY_SHOP_NOT_ENABLED');

    const noSearchStore = await api.get('/api/v1/buyer/catalog/search?store=DAIRY_STORE').set('Authorization', `Bearer ${buyerNo.token}`);
    assert.equal(noSearchStore.status, 403);

    // Cross-dairy isolation: Buyer A cannot fetch Dairy B product or override header
    const crossDetail = await api
      .get(`/api/v1/buyer/catalog/products/DAIRY_STORE/${pDairyB.id}`)
      .set('Authorization', `Bearer ${buyerA.token}`);
    assert.equal(crossDetail.status, 404);

    const crossHdr = await api
      .get('/api/v1/buyer/catalog/home')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .set('x-organization-id', yesB.orgId);
    assert.equal(crossHdr.status, 403);

    // Unauthorized non-buyer roles blocked
    for (const badToken of [farmerA.customerToken, adminA, saToken]) {
      const r = await api.get('/api/v1/buyer/catalog/home').set('Authorization', `Bearer ${badToken}`);
      assert.equal(r.status, 403);
    }

    // Search preserves seller identity
    const searchRes = await api
      .get('/api/v1/buyer/catalog/search?q=ghee&store=DFARM_STORE')
      .set('Authorization', `Bearer ${buyerA.token}`);
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.body.data.items.length, 1);
    assert.equal(searchRes.body.data.items[0].ownershipType, 'DFARM_STORE');

    // Cart refresh detects price change WITHOUT modifying stock
    await api
      .patch(`/api/v1/dairy-store/products/${pActiveA.id}/price`)
      .set('Authorization', `Bearer ${adminA}`)
      .send({ sellingPrice: 120, expectedVersion: 1 });

    const refreshRes = await api
      .post('/api/v1/buyer/cart/refresh')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        items: [
          { ownershipType: 'DAIRY_STORE', productId: pActiveA.id, expectedUnitPrice: 100 },
          { ownershipType: 'DFARM_STORE', productId: cVisible.id, expectedUnitPrice: 650 },
        ],
      });
    assert.equal(refreshRes.status, 200);
    const refreshedA = refreshRes.body.data.results.find((r) => r.productId === pActiveA.id);
    assert.equal(refreshedA.priceChanged, true);
    assert.equal(refreshedA.item.sellingPrice, 120);
    assert.equal(refreshedA.item.availableStockQuantity, 10); // Stock untouched!

    // Notifications outbox enabled in Prompt 5 (returns empty array before any orders exist)
    const notif = await api.get('/api/v1/buyer/notifications').set('Authorization', `Bearer ${buyerA.token}`);
    assert.equal(notif.status, 200);
    assert.equal(notif.body.supported, true);
    assert.equal(notif.body.data.length, 0);

    // Silence unused var warning
    assert.ok(buyerB.token);
  });

  it('4. Exposes Super Admin categories with signed images in Buyer Shop by Category and filters across stores', async () => {
    const validPng = Buffer.from([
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

    const dairy = await seedIsolatedDairyTenant('P4CAT');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id = $1;`, [dairy.orgId]);
    await seedMilk(dairy);
    const saToken = await seedPlatformAdmin();
    const dairyAdmin = await seedDairyAdmin(dairy);
    const buyer = await seedBuyer(dairy, 'Cat Buyer');

    // Create active category with image + inactive category (must NOT show in Shop by Category)
    const activeCat = (
      await api.post('/api/v1/platform/central-store/categories').set('Authorization', `Bearer ${saToken}`).send({
        name: 'Festival Mithai', sortOrder: 10,
      })
    ).body.data;
    const imgCat = (
      await api.post(`/api/v1/platform/central-store/categories/${activeCat.id}/image`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({ filename: 'mithai.png', mimeType: 'image/png', contentBase64: validPng })
    ).body.data;
    assert.equal(imgCat.hasImage, true);

    const hiddenCat = (
      await api.post('/api/v1/platform/central-store/categories').set('Authorization', `Bearer ${saToken}`).send({
        name: 'Hidden Seasonal', sortOrder: 99,
      })
    ).body.data;
    await api.patch(`/api/v1/platform/central-store/categories/${hiddenCat.id}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ isActive: false });

    // Assign one Dairy Store product and one Central Store product to Festival Mithai
    await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${dairyAdmin}`).send({
      name: 'Local Kaju Katli', sku: 'DS-KAJU-1', categoryId: activeCat.id, sellingPrice: 450, unit: 'PACK', openingStock: 5,
    });
    await api.post('/api/v1/platform/central-store/products').set('Authorization', `Bearer ${saToken}`).send({
      name: 'DFarm Besan Ladoo', sku: 'CS-LADOO-1', categoryId: activeCat.id, sellingPrice: 380, unit: 'PACK', openingStock: 8, visibilityStatus: 'VISIBLE',
    });

    const homeRes = await api.get('/api/v1/buyer/catalog/home').set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(homeRes.status, 200);
    const homeCats = homeRes.body.data.categories;
    const foundCat = homeCats.find((c) => c.slug === activeCat.slug);
    assert.ok(foundCat, 'Super Admin category must appear in Buyer home categories');
    assert.equal(foundCat.hasImage, true);
    assert.ok(String(foundCat.imageUrl || '').includes('/category-images/'));
    assert.equal(homeCats.some((c) => c.slug === hiddenCat.slug), false, 'Inactive category must be hidden');

    // Category search returns BOTH Dairy Store and Central Store products in Festival Mithai
    const catSearch = await api
      .get(`/api/v1/buyer/catalog/search?category=${encodeURIComponent(activeCat.slug)}`)
      .set('Authorization', `Bearer ${buyer.token}`);
    assert.equal(catSearch.status, 200);
    assert.equal(catSearch.body.data.items.length, 2);
    assert.ok(catSearch.body.data.items.some((i) => i.ownershipType === 'DAIRY_STORE' && i.sku === 'DS-KAJU-1'));
    assert.ok(catSearch.body.data.items.some((i) => i.ownershipType === 'DFARM_STORE' && i.sku === 'CS-LADOO-1'));

    // Signed category image URL works directly for mobile <Image>
    const imgGet = await api.get(foundCat.imageUrl);
    assert.equal(imgGet.status, 200);
    assert.equal(imgGet.headers['content-type'], 'image/png');
  });

  it('3. Enforces Buyer address CRUD, PIN/coord validation, ownership & neutral delivery message', async () => {
    const dairy = await seedIsolatedDairyTenant('P4ADDR');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id = $1;`, [dairy.orgId]);
    const buyer1 = await seedBuyer(dairy, 'Addr Buyer 1');
    const buyer2 = await seedBuyer(dairy, 'Addr Buyer 2');

    // Invalid PIN rejected
    const badPin = await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyer1.token}`).send({
      houseBuilding: '12A Green', streetArea: 'MG Road', city: 'Pune', pinCode: '001234',
    });
    assert.equal(badPin.status, 400);

    // Forged ownership rejected
    const forgedOwner = await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyer1.token}`).send({
      houseBuilding: '12A Green', streetArea: 'MG Road', city: 'Pune', pinCode: '411001',
      buyerMembershipId: buyer2.memId,
    });
    assert.equal(forgedOwner.status, 403);

    // Create HOME with GPS coordinates (first address auto-selected default)
    const addr1Res = await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyer1.token}`).send({
      label: 'HOME', houseBuilding: 'Flat 401', streetArea: 'FC Road', landmark: 'Park',
      city: 'Pune', state: 'Maharashtra', pinCode: '411004',
      latitude: 18.5204, longitude: 73.8567, coordSource: 'GPS',
    });
    assert.equal(addr1Res.status, 201);
    const addr1 = addr1Res.body.data;
    assert.equal(addr1.isDefault, true);
    assert.equal(addr1.deliveryEligibilityNote, 'Delivery availability will be confirmed at checkout.');

    // Create WORK without coordinates
    const addr2Res = await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyer1.token}`).send({
      label: 'WORK', houseBuilding: 'Office 9', streetArea: 'Baner Road', city: 'Pune', pinCode: '411045',
    });
    assert.equal(addr2Res.status, 201);
    const addr2 = addr2Res.body.data;

    // Cross-buyer isolation: Buyer 2 cannot read/edit/select/delete Buyer 1's address
    const b2List = await api.get('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyer2.token}`);
    assert.equal(b2List.body.data.length, 0);

    const b2Edit = await api.patch(`/api/v1/buyer/addresses/${addr1.id}`).set('Authorization', `Bearer ${buyer2.token}`).send({ city: 'Hack' });
    assert.equal(b2Edit.status, 404);

    const b2Del = await api.delete(`/api/v1/buyer/addresses/${addr1.id}`).set('Authorization', `Bearer ${buyer2.token}`);
    assert.equal(b2Del.status, 404);

    // Update, select default, and soft delete promotes remaining address
    const upd = await api.patch(`/api/v1/buyer/addresses/${addr2.id}`).set('Authorization', `Bearer ${buyer1.token}`).send({
      landmark: 'Metro Gate',
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.data.landmark, 'Metro Gate');

    const del = await api.delete(`/api/v1/buyer/addresses/${addr1.id}`).set('Authorization', `Bearer ${buyer1.token}`);
    assert.equal(del.status, 200);

    const afterList = await api.get('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyer1.token}`);
    assert.equal(afterList.body.data.length, 1);
    assert.equal(afterList.body.data[0].id, addr2.id);
    assert.equal(afterList.body.data[0].isDefault, true);
  });
});
