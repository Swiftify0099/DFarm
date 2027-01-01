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
import { errorHandler } from '../dist/middleware/error-handler.js';
import { buyerOrderService } from '../dist/application/services/BuyerOrderService.js';

async function seedPlatformAdmin() {
  const id = crypto.randomUUID();
  const phone = `+9199${Math.floor(10000000 + Math.random() * 89999999)}`;
  await controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, NULL, $2, 'P234 Super Admin', $3, $4, 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE', NOW(), NOW());`,
    [id, `p234sa-${id.slice(0, 8)}`, `p234sa-${id.slice(0, 8)}@test.local`, phone]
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
     VALUES ($1, $2, $3, 'P234 Admin', $4, $5, $5, $5, 'DAIRY_ADMIN', 'DAIRY_ADMIN', 'ACTIVE', NOW(), NOW());`,
    [id, tenant.orgId, `p234adm-${id.slice(0, 8)}`, `p234adm-${id.slice(0, 8)}@test.local`, phone]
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

async function seedBuyer(tenant, name = 'Synthetic Buyer P234') {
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

function makeMockRes() {
  return {
    req: { id: 'req-p234-test' },
    headersSent: false,
    statusCode: 200,
    payload: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.payload = body;
      return this;
    },
  };
}

describe('Phase 23.4 — Checkout Root Cause, Schema Error Classification & Full Order Lifecycle (OFFLINE pg-mem)', () => {
  it('1. Maps PG 42703 / 42P01 missing-migration errors to safe 503 SCHEMA_MIGRATION_REQUIRED without leaking SQL internals', () => {
    const req = { id: 'req-schema-1', originalUrl: '/api/v1/buyer/checkout/place' };

    const colErr = Object.assign(
      new Error('column "idempotency_key" of relation "dairy_store_stock_movements" does not exist'),
      { code: '42703' }
    );
    const res1 = makeMockRes();
    errorHandler(colErr, req, res1, () => {});
    assert.equal(res1.statusCode, 503);
    assert.equal(res1.payload.success, false);
    assert.equal(res1.payload.error.code, 'SCHEMA_MIGRATION_REQUIRED');
    assert.doesNotMatch(res1.payload.error.message, /idempotency_key|dairy_store_stock_movements|SELECT|INSERT/i);

    const tblErr = Object.assign(
      new Error('relation "buyer_stock_compensation_jobs" does not exist'),
      { code: '42P01' }
    );
    const res2 = makeMockRes();
    errorHandler(tblErr, req, res2, () => {});
    assert.equal(res2.statusCode, 503);
    assert.equal(res2.payload.error.code, 'SCHEMA_MIGRATION_REQUIRED');
    assert.doesNotMatch(res2.payload.error.message, /buyer_stock_compensation_jobs|relation/i);
  });

  it('2. Verifies single-product (DAIRY_STORE & DFARM_STORE), multi-product split, COD vs ONLINE unconfigured, auth/ownership/stock errors, idempotency recovery & new checkout after completion', async () => {
    const dairyA = await seedIsolatedDairyTenant('P234A');
    const dairyB = await seedIsolatedDairyTenant('P234B');
    await controlDb.query(
      `UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id IN ($1, $2);`,
      [dairyA.orgId, dairyB.orgId]
    );

    const saToken = await seedPlatformAdmin();
    const adminA = await seedDairyAdmin(dairyA);
    const adminB = await seedDairyAdmin(dairyB);
    const buyerA = await seedBuyer(dairyA, 'Synthetic Buyer A P234');
    const buyerB = await seedBuyer(dairyB, 'Synthetic Buyer B P234');

    // Configure Dairy A & DFarm Central Store delivery policies for PIN 416001
    await api
      .put('/api/v1/dairy-store/delivery-policy')
      .set('Authorization', `Bearer ${adminA}`)
      .send({
        deliveryEnabled: true,
        serviceablePinCodes: ['416001'],
        codEnabled: true,
        onlinePaymentEnabled: true,
        deliveryCharge: 15,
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
        onlinePaymentEnabled: true,
        deliveryCharge: 20,
        taxRatePercent: 0,
        slots: [{ code: 'STANDARD', label: 'Standard 10 AM–6 PM', startTime: '10:00', endTime: '18:00', isActive: true }],
      })
      .expect(200);

    // Seed DAIRY_STORE products (A & B) and DFARM_STORE product
    const dairyProdA = (
      await api
        .post('/api/v1/dairy-store/products')
        .set('Authorization', `Bearer ${adminA}`)
        .send({ name: 'P234 Curd', sku: 'P234-CURD-A', sellingPrice: 60, unit: 'PACK', openingStock: 10 })
        .expect(201)
    ).body.data;

    const dairyProdB = (
      await api
        .post('/api/v1/dairy-store/products')
        .set('Authorization', `Bearer ${adminB}`)
        .send({ name: 'P234 Dairy B Cheese', sku: 'P234-CHZ-B', sellingPrice: 200, unit: 'PACK', openingStock: 5 })
        .expect(201)
    ).body.data;

    const centralProd = (
      await api
        .post('/api/v1/platform/central-store/products')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ name: 'P234 Desi Ghee', sku: 'P234-GHEE-C', sellingPrice: 650, unit: 'JAR', openingStock: 10 })
        .expect(201)
    ).body.data;

    // Seed Buyer A delivery address
    const addrA = (
      await api
        .post('/api/v1/buyer/addresses')
        .set('Authorization', `Bearer ${buyerA.token}`)
        .send({
          label: 'HOME',
          recipientName: 'Synthetic Buyer A',
          houseBuilding: 'Flat 101, Test Residency',
          streetArea: 'Shahupuri',
          city: 'Kolhapur',
          state: 'Maharashtra',
          pinCode: '416001',
          isDefault: true,
        })
        .expect(201)
    ).body.data;

    const tdbA = await tenantDbManager.getStrictTenantDb(dairyA.orgId);

    // --- Unauthenticated checkout rejected ---
    await api
      .post('/api/v1/buyer/checkout/place')
      .send({
        idempotencyKey: 'CHK-UNAUTH-001',
        addressId: addrA.id,
        items: [{ ownershipType: 'DAIRY_STORE', productId: dairyProdA.id, quantity: 1, expectedUnitPrice: 60 }],
        paymentMethod: 'COD',
      })
      .expect(401);

    // --- Forged dairy header & cross-dairy product rejected ---
    await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .set('X-Dairy-Id', dairyB.orgId)
      .send({
        idempotencyKey: 'CHK-XDAIRY-001',
        addressId: addrA.id,
        items: [{ ownershipType: 'DAIRY_STORE', productId: dairyProdA.id, quantity: 1, expectedUnitPrice: 60 }],
        paymentMethod: 'COD',
      })
      .expect(403);

    const crossProdRes = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        idempotencyKey: 'CHK-XPROD-001',
        addressId: addrA.id,
        items: [{ ownershipType: 'DAIRY_STORE', productId: dairyProdB.id, quantity: 1, expectedUnitPrice: 200 }],
        paymentMethod: 'COD',
      })
      .expect(400);
    assert.equal(crossProdRes.body.error.code, 'CHECKOUT_NOT_ELIGIBLE');

    // --- Invalid address rejected ---
    await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        idempotencyKey: 'CHK-BADADDR-001',
        addressId: 'not-a-uuid',
        items: [{ ownershipType: 'DAIRY_STORE', productId: dairyProdA.id, quantity: 1, expectedUnitPrice: 60 }],
        paymentMethod: 'COD',
      })
      .expect(400);

    // --- ONLINE unconfigured returns honest 503 with zero order & zero stock change ---
    const savedProvider = process.env.BUYER_PAYMENT_PROVIDER;
    const savedSecret = process.env.BUYER_PAYMENT_WEBHOOK_SECRET;
    delete process.env.BUYER_PAYMENT_PROVIDER;
    delete process.env.BUYER_PAYMENT_WEBHOOK_SECRET;
    try {
      const onlineRes = await api
        .post('/api/v1/buyer/checkout/place')
        .set('Authorization', `Bearer ${buyerA.token}`)
        .send({
          idempotencyKey: 'CHK-ONLINE-UNCFG-001',
          addressId: addrA.id,
          items: [{ ownershipType: 'DAIRY_STORE', productId: dairyProdA.id, quantity: 1, expectedUnitPrice: 60 }],
          paymentMethod: 'ONLINE',
        })
        .expect(503);
      assert.equal(onlineRes.body.error.code, 'PAYMENT_PROVIDER_NOT_CONFIGURED');
    } finally {
      if (savedProvider !== undefined) process.env.BUYER_PAYMENT_PROVIDER = savedProvider;
      if (savedSecret !== undefined) process.env.BUYER_PAYMENT_WEBHOOK_SECRET = savedSecret;
    }

    const stockAfterOnlineFail = Number(
      (await tdbA.query(`SELECT stock_quantity FROM dairy_store_products WHERE id = $1;`, [dairyProdA.id])).rows[0]
        .stock_quantity
    );
    assert.equal(stockAfterOnlineFail, 10);

    // --- Insufficient stock rejected cleanly ---
    await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        idempotencyKey: 'CHK-OOS-001',
        addressId: addrA.id,
        items: [{ ownershipType: 'DAIRY_STORE', productId: dairyProdA.id, quantity: 99, expectedUnitPrice: 60 }],
        paymentMethod: 'COD',
      })
      .expect(400);

    // --- A. Single-product DAIRY_STORE COD checkout ---
    const keyDairySingle = `CHK-P234-DS-${crypto.randomBytes(4).toString('hex')}`;
    const singleDairyRes = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        idempotencyKey: keyDairySingle,
        addressId: addrA.id,
        items: [{ ownershipType: 'DAIRY_STORE', productId: dairyProdA.id, quantity: 2, expectedUnitPrice: 60 }],
        paymentMethod: 'COD',
        selectedSlots: { DAIRY: 'MORNING' },
        confirmPriceChanges: false,
      })
      .expect(201);

    const dsOrder = singleDairyRes.body.data;
    assert.equal(dsOrder.isDuplicate, false);
    assert.equal(dsOrder.checkout.paymentMethod, 'COD');
    assert.equal(dsOrder.checkout.paymentStatus, 'COD_PENDING');
    assert.equal(dsOrder.checkout.checkoutStatus, 'PLACED');
    assert.equal(dsOrder.checkout.grandTotal, 135); // 2 * 60 + 15 delivery
    assert.equal(dsOrder.sellerOrders.length, 1);
    assert.equal(dsOrder.sellerOrders[0].sellerType, 'DAIRY');
    assert.equal(dsOrder.sellerOrders[0].organizationId, dairyA.orgId);

    // Stock deducted once: 10 - 2 = 8
    assert.equal(
      Number(
        (await tdbA.query(`SELECT stock_quantity FROM dairy_store_products WHERE id = $1;`, [dairyProdA.id])).rows[0]
          .stock_quantity
      ),
      8
    );

    // Response-lost retry / reconciliation recovers exact order without duplicate creation
    const recovered = await api
      .get(`/api/v1/buyer/checkouts/by-idempotency/${encodeURIComponent(keyDairySingle)}`)
      .set('Authorization', `Bearer ${buyerA.token}`)
      .expect(200);
    assert.equal(recovered.body.data.checkout.id, dsOrder.checkout.id);
    assert.equal(recovered.body.data.isDuplicate, true);

    // Retry place with same idempotencyKey returns 200 duplicate, no extra deduction
    const dupPlace = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        idempotencyKey: keyDairySingle,
        addressId: addrA.id,
        items: [{ ownershipType: 'DAIRY_STORE', productId: dairyProdA.id, quantity: 2, expectedUnitPrice: 60 }],
        paymentMethod: 'COD',
      })
      .expect(200);
    assert.equal(dupPlace.body.data.checkout.id, dsOrder.checkout.id);
    assert.equal(dupPlace.body.data.isDuplicate, true);
    assert.equal(
      Number(
        (await tdbA.query(`SELECT stock_quantity FROM dairy_store_products WHERE id = $1;`, [dairyProdA.id])).rows[0]
          .stock_quantity
      ),
      8
    );

    // Other buyer cannot recover Buyer A's checkout by idempotency key
    const otherRecover = await api
      .get(`/api/v1/buyer/checkouts/by-idempotency/${encodeURIComponent(keyDairySingle)}`)
      .set('Authorization', `Bearer ${buyerB.token}`)
      .expect(200);
    assert.equal(otherRecover.body.data, null);

    // --- B. Single-product DFARM_STORE COD checkout with NEW idempotencyKey after completion ---
    const keyCentralSingle = `CHK-P234-CS-${crypto.randomBytes(4).toString('hex')}`;
    const singleCentralRes = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        idempotencyKey: keyCentralSingle,
        addressId: addrA.id,
        items: [{ ownershipType: 'DFARM_STORE', productId: centralProd.id, quantity: 1, expectedUnitPrice: 650 }],
        paymentMethod: 'COD',
        selectedSlots: { DFARM_STORE: 'STANDARD' },
      })
      .expect(201);
    const csOrder = singleCentralRes.body.data;
    assert.equal(csOrder.checkout.grandTotal, 670); // 650 + 20 delivery
    assert.equal(csOrder.sellerOrders.length, 1);
    assert.equal(csOrder.sellerOrders[0].sellerType, 'DFARM_STORE');
    assert.equal(csOrder.sellerOrders[0].organizationId, null);
    assert.equal(
      Number(
        (await controlDb.query(`SELECT stock_quantity FROM central_store_products WHERE id = $1;`, [centralProd.id]))
          .rows[0].stock_quantity
      ),
      9
    );

    // --- C. Multi-product mixed checkout (DAIRY_STORE + DFARM_STORE) ---
    const keyMixed = `CHK-P234-MX-${crypto.randomBytes(4).toString('hex')}`;
    const mixedRes = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        idempotencyKey: keyMixed,
        addressId: addrA.id,
        items: [
          { ownershipType: 'DAIRY_STORE', productId: dairyProdA.id, quantity: 1, expectedUnitPrice: 60 },
          { ownershipType: 'DFARM_STORE', productId: centralProd.id, quantity: 2, expectedUnitPrice: 650 },
        ],
        paymentMethod: 'COD',
        selectedSlots: { DAIRY: 'MORNING', DFARM_STORE: 'STANDARD' },
      })
      .expect(201);
    const mx = mixedRes.body.data;
    assert.equal(mx.sellerOrders.length, 2);
    assert.equal(mx.checkout.grandSubtotal, 1360);
    assert.equal(mx.checkout.grandDeliveryCharge, 35);
    assert.equal(mx.checkout.grandTotal, 1395);
    assert.equal(
      Number(
        (await tdbA.query(`SELECT stock_quantity FROM dairy_store_products WHERE id = $1;`, [dairyProdA.id])).rows[0]
          .stock_quantity
      ),
      7
    );
    assert.equal(
      Number(
        (await controlDb.query(`SELECT stock_quantity FROM central_store_products WHERE id = $1;`, [centralProd.id]))
          .rows[0].stock_quantity
      ),
      7
    );

    // My Orders returns all 3 persisted checkouts
    const myOrdersRes = await api
      .get('/api/v1/buyer/checkouts')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .expect(200);
    assert.equal(myOrdersRes.body.data.length, 3);
    const ids = new Set(myOrdersRes.body.data.map((c) => c.checkout.id));
    assert.ok(ids.has(dsOrder.checkout.id));
    assert.ok(ids.has(csOrder.checkout.id));
    assert.ok(ids.has(mx.checkout.id));

    // --- D. Simulated missing migration 090 (42703 on idempotency_key) -> 503 SCHEMA_MIGRATION_REQUIRED & zero order/stock leak ---
    const origGetStrict = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);
    const keyMissingMig = `CHK-P234-42703-${crypto.randomBytes(4).toString('hex')}`;
    tenantDbManager.getStrictTenantDb = async (orgId) => {
      const real = await origGetStrict(orgId);
      return {
        ...real,
        withTransaction: async (cb) =>
          real.withTransaction(async (client) => {
            const origQ = client.query.bind(client);
            client.query = async (sql, params) => {
              if (/INSERT INTO dairy_store_stock_movements/i.test(String(sql))) {
                throw Object.assign(
                  new Error('column "idempotency_key" of relation "dairy_store_stock_movements" does not exist'),
                  { code: '42703' }
                );
              }
              return origQ(sql, params);
            };
            return cb(client);
          }),
      };
    };
    try {
      const migErrRes = await api
        .post('/api/v1/buyer/checkout/place')
        .set('Authorization', `Bearer ${buyerA.token}`)
        .send({
          idempotencyKey: keyMissingMig,
          addressId: addrA.id,
          items: [{ ownershipType: 'DAIRY_STORE', productId: dairyProdA.id, quantity: 1, expectedUnitPrice: 60 }],
          paymentMethod: 'COD',
        })
        .expect(503);
      assert.equal(migErrRes.body.error.code, 'SCHEMA_MIGRATION_REQUIRED');
      assert.doesNotMatch(migErrRes.body.error.message, /idempotency_key|dairy_store_stock_movements/i);
    } finally {
      tenantDbManager.getStrictTenantDb = origGetStrict;
    }

    // Confirm zero order created and stock untouched (still 7)
    const missingCheck = await buyerOrderService.getBuyerCheckoutByIdempotencyKey(
      {
        globalCustomerId: buyerA.globalId,
        buyerMembershipId: buyerA.memId,
        organizationId: dairyA.orgId,
      },
      keyMissingMig
    );
    assert.equal(missingCheck, null);
    assert.equal(
      Number(
        (await tdbA.query(`SELECT stock_quantity FROM dairy_store_products WHERE id = $1;`, [dairyProdA.id])).rows[0]
          .stock_quantity
      ),
      7
    );
  });
});
