import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  api,
  seedIsolatedDairyTenant,
  tokenService,
} from './test-harness.mjs';
import { db as controlDb } from '../dist/infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../dist/infrastructure/database/TenantDatabaseManager.js';

async function seedPlatformAdmin() {
  const id = crypto.randomUUID();
  const phone = `+9199${Math.floor(10000000 + Math.random() * 89999999)}`;
  await controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, NULL, $2, 'P235 Super Admin', $3, $4, 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE', NOW(), NOW());`,
    [id, `p235sa-${id.slice(0, 8)}`, `p235sa-${id.slice(0, 8)}@test.local`, phone]
  );
  return tokenService.signToken({
    userId: id,
    role: 'SUPER_ADMIN',
    actorType: 'STAFF',
    phoneNumber: phone,
  });
}

async function seedDairyAdmin(tenant) {
  const id = crypto.randomUUID();
  const phone = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, mobile_number, normalized_mobile_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, 'P235 Admin', $4, $5, $5, $5, 'DAIRY_ADMIN', 'DAIRY_ADMIN', 'ACTIVE', NOW(), NOW());`,
    [id, tenant.orgId, `p235adm-${id.slice(0, 8)}`, `p235adm-${id.slice(0, 8)}@test.local`, phone]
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

async function seedBuyer(tenant, name = 'Synthetic Buyer P235') {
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
    globalCustomerId: globalId,
    organizationId: tenant.orgId,
    role: 'MILK_BUYER',
    actorType: 'CUSTOMER',
    buyerMembershipId: memId,
    fullName: name,
    phoneNumber: phone,
  });
  return { globalId, memId, phone, token };
}

describe('Phase 23.5 — Address Coordinates, PIN Policy, COD Integration & Buyer Catalog Ownership Guard', () => {
  it('1. Enforces exact address coordinates, coordSource preservation, ownership scope, PIN coverage, COD toggle, deleted address rejection & single stock deduction', async () => {
    const dairy = await seedIsolatedDairyTenant('P235D');
    await controlDb.query(
      `UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id = $1;`,
      [dairy.orgId]
    );
    const saToken = await seedPlatformAdmin();
    const adminToken = await seedDairyAdmin(dairy);
    const buyer = await seedBuyer(dairy, 'Synthetic Buyer P235');

    // Seed dairy store product + central store product
    const dairyProd = (
      await api
        .post('/api/v1/dairy-store/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'P235 Fresh Curd', sku: 'P235-CURD', sellingPrice: 80, unit: 'PACK', openingStock: 10 })
        .expect(201)
    ).body.data;

    const centralProd = (
      await api
        .post('/api/v1/platform/central-store/products')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ name: 'P235 Farm Ghee', sku: 'P235-GHEE', sellingPrice: 500, unit: 'JAR', openingStock: 5 })
        .expect(201)
    ).body.data;

    // 1. Address ownership check fix in buyer-catalog.routes.ts:
    //    Valid echoed globalCustomerId succeeds; forged globalCustomerId is rejected (403)
    await api
      .post('/api/v1/buyer/addresses')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        globalCustomerId: crypto.randomUUID(),
        label: 'HOME',
        houseBuilding: '10, Forged Apt',
        streetArea: 'Shahupuri',
        city: 'Kolhapur',
        pinCode: '416001',
      })
      .expect(403);

    const addr1 = (
      await api
        .post('/api/v1/buyer/addresses')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          globalCustomerId: buyer.globalId,
          label: 'HOME',
          recipientName: 'Synthetic Buyer P235',
          houseBuilding: '12A, Shahu Apt',
          streetArea: 'Shahupuri',
          landmark: 'Near Bus Stand',
          city: 'Kolhapur',
          state: 'Maharashtra',
          pinCode: '416001',
          latitude: 16.7051234,
          longitude: 74.2432567,
          coordSource: 'GPS',
        })
        .expect(201)
    ).body.data;
    assert.equal(addr1.latitude, 16.7051234);
    assert.equal(addr1.longitude, 74.2432567);
    assert.equal(addr1.coordSource, 'GPS');
    assert.equal(addr1.isDefault, true);

    // 2. Partial coordinates rejected (latitude without longitude)
    await api
      .post('/api/v1/buyer/addresses')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        label: 'WORK',
        houseBuilding: '5, Office',
        streetArea: 'Station Road',
        city: 'Kolhapur',
        pinCode: '416001',
        latitude: 16.7,
      })
      .expect(400);

    // 3. Edit text only -> preserves unchanged coordinates & coordSource
    const addr1Edited = (
      await api
        .patch(`/api/v1/buyer/addresses/${addr1.id}`)
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({ streetArea: 'Shahupuri 3rd Lane' })
        .expect(200)
    ).body.data;
    assert.equal(addr1Edited.streetArea, 'Shahupuri 3rd Lane');
    assert.equal(addr1Edited.latitude, 16.7051234);
    assert.equal(addr1Edited.longitude, 74.2432567);
    assert.equal(addr1Edited.coordSource, 'GPS');

    // 4. Add second address with distinct PIN & PIN_ADJUST coordinates (no coordinate leak)
    const addr2 = (
      await api
        .post('/api/v1/buyer/addresses')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          label: 'WORK',
          houseBuilding: '42, Tech Park',
          streetArea: 'Baner Road',
          city: 'Pune',
          state: 'Maharashtra',
          pinCode: '411045',
          latitude: 18.5590123,
          longitude: 73.7868456,
          coordSource: 'PIN_ADJUST',
        })
        .expect(201)
    ).body.data;
    assert.equal(addr2.latitude, 18.5590123);
    assert.equal(addr2.longitude, 73.7868456);
    assert.equal(addr2.coordSource, 'PIN_ADJUST');
    assert.equal(addr2.pinCode, '411045');

    // 5. Missing delivery policy fails closed on quote (canProceed === false)
    const noPolicyQuote = (
      await api
        .post('/api/v1/buyer/checkout/quote')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          addressId: addr1.id,
          items: [{ ownershipType: 'DAIRY_STORE', productId: dairyProd.id, quantity: 1, expectedUnitPrice: 80 }],
        })
        .expect(200)
    ).body.data;
    assert.equal(noPolicyQuote.canProceed, false);
    assert.match(noPolicyQuote.blockingReasons.join(' '), /delivery is not currently enabled/i);

    // 6. Enable Dairy delivery for 416001 ONLY with COD disabled first
    await api
      .put('/api/v1/dairy-store/delivery-policy')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        deliveryEnabled: true,
        serviceablePinCodes: ['416001'],
        codEnabled: false,
        onlinePaymentEnabled: true,
        deliveryCharge: 10,
        taxRatePercent: 0,
        slots: [{ code: 'MORNING', label: 'Morning 6–8 AM', startTime: '06:00', endTime: '08:00', isActive: true }],
      })
      .expect(200);

    // Unsupported PIN (411045) blocked
    const wrongPinQuote = (
      await api
        .post('/api/v1/buyer/checkout/quote')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          addressId: addr2.id,
          items: [{ ownershipType: 'DAIRY_STORE', productId: dairyProd.id, quantity: 1, expectedUnitPrice: 80 }],
        })
        .expect(200)
    ).body.data;
    assert.equal(wrongPinQuote.canProceed, false);
    assert.match(wrongPinQuote.blockingReasons.join(' '), /411045/);

    // COD disabled quote reports COD unavailable and ONLINE unconfigured
    const codOffQuote = (
      await api
        .post('/api/v1/buyer/checkout/quote')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({
          addressId: addr1.id,
          items: [{ ownershipType: 'DAIRY_STORE', productId: dairyProd.id, quantity: 1, expectedUnitPrice: 80 }],
        })
        .expect(200)
    ).body.data;
    assert.equal(codOffQuote.availablePaymentMethods.find((m) => m.method === 'COD').available, false);
    assert.equal(codOffQuote.availablePaymentMethods.find((m) => m.method === 'ONLINE').available, false);

    // Attempting COD when codEnabled=false fails cleanly
    await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        idempotencyKey: 'CHK-P235-CODOFF-1',
        addressId: addr1.id,
        items: [{ ownershipType: 'DAIRY_STORE', productId: dairyProd.id, quantity: 1, expectedUnitPrice: 80 }],
        paymentMethod: 'COD',
      })
      .expect(400);

    // Attempting ONLINE when gateway is unconfigured returns 503 PAYMENT_PROVIDER_NOT_CONFIGURED
    const onlineErr = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        idempotencyKey: 'CHK-P235-ONLINE-1',
        addressId: addr1.id,
        items: [{ ownershipType: 'DAIRY_STORE', productId: dairyProd.id, quantity: 1, expectedUnitPrice: 80 }],
        paymentMethod: 'ONLINE',
      })
      .expect(503);
    assert.equal(onlineErr.body.error.code, 'PAYMENT_PROVIDER_NOT_CONFIGURED');

    // 7. Enable COD for Dairy + Central Store on PIN 416001
    await api
      .put('/api/v1/dairy-store/delivery-policy')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        deliveryEnabled: true,
        serviceablePinCodes: ['416001'],
        codEnabled: true,
        onlinePaymentEnabled: false,
        deliveryCharge: 10,
        taxRatePercent: 0,
        slots: [{ code: 'MORNING', label: 'Morning 6–8 AM', startTime: '06:00', endTime: '08:00', isActive: true }],
      })
      .expect(200);

    await api
      .put('/api/v1/platform/central-store/delivery-policy')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        deliveryEnabled: true,
        serviceablePinCodes: ['416001'],
        codEnabled: true,
        onlinePaymentEnabled: false,
        deliveryCharge: 25,
        taxRatePercent: 0,
        slots: [{ code: 'STANDARD', label: 'Standard 10 AM–6 PM', startTime: '10:00', endTime: '18:00', isActive: true }],
      })
      .expect(200);

    // 8. Place multi-seller COD checkout with exact saved addr1
    const placeRes = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        idempotencyKey: 'CHK-P235-COD-OK-1',
        addressId: addr1.id,
        items: [
          { ownershipType: 'DAIRY_STORE', productId: dairyProd.id, quantity: 2, expectedUnitPrice: 80 },
          { ownershipType: 'DFARM_STORE', productId: centralProd.id, quantity: 1, expectedUnitPrice: 500 },
        ],
        paymentMethod: 'COD',
        selectedSlots: { DAIRY: 'MORNING', DFARM_STORE: 'STANDARD' },
      })
      .expect(201);
    const created = placeRes.body.data;
    assert.equal(created.isDuplicate, false);
    assert.equal(created.sellerOrders.length, 2);
    assert.equal(created.checkout.address.id, addr1.id);
    assert.equal(created.checkout.address.pinCode, '416001');
    assert.equal(created.checkout.address.streetArea, 'Shahupuri 3rd Lane');
    assert.equal(created.checkout.paymentStatus, 'COD_PENDING');

    // Duplicate replay with same idempotencyKey returns SAME checkout without double stock deduction
    const replay = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        idempotencyKey: 'CHK-P235-COD-OK-1',
        addressId: addr1.id,
        items: [
          { ownershipType: 'DAIRY_STORE', productId: dairyProd.id, quantity: 2, expectedUnitPrice: 80 },
          { ownershipType: 'DFARM_STORE', productId: centralProd.id, quantity: 1, expectedUnitPrice: 500 },
        ],
        paymentMethod: 'COD',
        selectedSlots: { DAIRY: 'MORNING', DFARM_STORE: 'STANDARD' },
      })
      .expect(200);
    assert.equal(replay.body.data.isDuplicate, true);
    assert.equal(replay.body.data.checkout.id, created.checkout.id);

    const tdb = await tenantDbManager.getStrictTenantDb(dairy.orgId);
    const dStock = await tdb.query(`SELECT stock_quantity FROM dairy_store_products WHERE id = $1;`, [dairyProd.id]);
    assert.equal(Number(dStock.rows[0].stock_quantity), 8); // 10 - 2 deducted ONCE
    const cStock = await controlDb.query(`SELECT stock_quantity FROM central_store_products WHERE id = $1;`, [centralProd.id]);
    assert.equal(Number(cStock.rows[0].stock_quantity), 4); // 5 - 1 deducted ONCE

    // My Orders returns the real persisted checkout
    const ordersList = (
      await api
        .get('/api/v1/buyer/checkouts')
        .set('Authorization', `Bearer ${buyer.token}`)
        .expect(200)
    ).body.data;
    assert.equal(ordersList.length, 1);
    assert.equal(ordersList[0].checkout.id, created.checkout.id);

    // 9. Deleted address cannot be used for quote or checkout
    await api
      .delete(`/api/v1/buyer/addresses/${addr2.id}`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .expect(200);

    await api
      .post('/api/v1/buyer/checkout/quote')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({
        addressId: addr2.id,
        items: [{ ownershipType: 'DAIRY_STORE', productId: dairyProd.id, quantity: 1, expectedUnitPrice: 80 }],
      })
      .expect(404);
  });
});
