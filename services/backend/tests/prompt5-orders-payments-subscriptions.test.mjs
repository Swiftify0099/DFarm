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
     VALUES ($1, NULL, $2, 'P5 Super Admin', $3, $4, 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE', NOW(), NOW());`,
    [id, `p5sa-${id.slice(0, 8)}`, `p5sa-${id.slice(0, 8)}@test.local`, phone]
  );
  return tokenService.signToken({ userId: id, role: 'SUPER_ADMIN', actorType: 'STAFF', phoneNumber: phone });
}

async function seedDairyAdmin(tenant) {
  const id = crypto.randomUUID();
  const phone = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, mobile_number, normalized_mobile_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, 'P5 Admin', $4, $5, $5, $5, 'DAIRY_ADMIN', 'DAIRY_ADMIN', 'ACTIVE', NOW(), NOW());`,
    [id, tenant.orgId, `p5adm-${id.slice(0, 8)}`, `p5adm-${id.slice(0, 8)}@test.local`, phone]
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

async function seedBuyer(tenant, name = 'Buyer P5') {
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
     VALUES ($1, $2, NULL, 'COW', 60.00, 'FLAT_PER_LITER', 1, TRUE),
            ($3, $2, NULL, 'BUFFALO', 75.00, 'FLAT_PER_LITER', 1, TRUE);`,
    [crypto.randomUUID(), tenant.orgId, crypto.randomUUID()]
  );
  await tenant.tenantDb.query(
    `INSERT INTO milk_tanks (id, organization_id, center_id, tank_code, tank_name, tank_type, milk_category, measurement_unit, capacity_quantity, current_quantity, held_quantity, is_active)
     VALUES ($1, $2, $3, 'T-COW', 'Cow Tank', 'CHILLER_VAT', 'COW', 'LITERS', 500, 120, 0, TRUE),
            ($4, $2, $3, 'T-BUF', 'Buffalo Tank', 'CHILLER_VAT', 'BUFFALO', 'LITERS', 500, 80, 0, TRUE);`,
    [crypto.randomUUID(), tenant.orgId, tenant.centerAId, crypto.randomUUID()]
  );
}

function signWebhookBody(bodyObj, secret) {
  const raw = JSON.stringify(bodyObj);
  return crypto.createHmac('sha256', secret).update(raw).digest('hex');
}

describe('Prompt 5 — Orders, Multi-Seller Checkout, Payments, Coverage, Lifecycle & Subscriptions', () => {
  it('1. Registers migration 086 (CONTROL_PLANE) cleanly with active manifest validation', () => {
    const m086 = MIGRATION_MANIFEST.find((m) => m.version === '086');
    assert.ok(m086 && m086.target === MigrationTarget.CONTROL_PLANE);
    const dir = resolveMigrationsDir(path.resolve(process.cwd()));
    const validated = validateMigrationsDirectory(dir);
    assert.equal(validated.quarantinedEntries, 1);
    assert.ok(validated.activeEntries >= 84);
  });

  it('2. Runs full mixed-seller checkout, splitting, coverage mismatch, price-change confirm, concurrency, lifecycle, COD, idempotent restore & notifications', async () => {
    const yesA = await seedIsolatedDairyTenant('P5YESA');
    const yesB = await seedIsolatedDairyTenant('P5YESB');
    const noDairy = await seedIsolatedDairyTenant('P5NO');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id IN ($1, $2);`, [yesA.orgId, yesB.orgId]);
    await controlDb.query(`UPDATE organizations SET has_own_shop = FALSE, status = 'ACTIVE' WHERE id = $1;`, [noDairy.orgId]);

    await seedMilk(yesA);
    await seedMilk(noDairy);

    const saToken = await seedPlatformAdmin();
    const adminA = await seedDairyAdmin(yesA);
    const adminB = await seedDairyAdmin(yesB);
    const adminNo = await seedDairyAdmin(noDairy);
    const buyerA1 = await seedBuyer(yesA, 'Buyer A1');
    const buyerA2 = await seedBuyer(yesA, 'Buyer A2');
    const buyerNo = await seedBuyer(noDairy, 'Buyer No');
    const farmerA = await seedApprovedFarmer(yesA);

    // Seed Dairy A Paneer (stock = 5) & limited stock item (stock = 1)
    const paneer = (
      await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${adminA}`).send({
        name: 'A Fresh Paneer', sku: 'P5-PAN', sellingPrice: 100, unit: 'PACK', openingStock: 5,
      })
    ).body.data;

    const lastUnit = (
      await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${adminA}`).send({
        name: 'A Last Curd', sku: 'P5-LAST', sellingPrice: 50, unit: 'PACK', openingStock: 1,
      })
    ).body.data;

    // Seed Central Store Ghee (stock = 10)
    const centralGhee = (
      await api.post('/api/v1/platform/central-store/products').set('Authorization', `Bearer ${saToken}`).send({
        name: 'DFarm Central Ghee', sku: `P5-GHEE-${crypto.randomBytes(2).toString('hex')}`, sellingPrice: 600, unit: 'JAR', openingStock: 10, visibilityStatus: 'VISIBLE',
      })
    ).body.data;

    // Save addresses
    const addr411001 = (
      await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyerA1.token}`).send({
        label: 'HOME', houseBuilding: '101A', streetArea: 'Shivajinagar', city: 'Pune', pinCode: '411001',
      })
    ).body.data;

    const addr411002 = (
      await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyerA1.token}`).send({
        label: 'WORK', houseBuilding: '202B', streetArea: 'Kothrud', city: 'Pune', pinCode: '411002',
      })
    ).body.data;

    const addrA2 = (
      await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyerA2.token}`).send({
        label: 'HOME', houseBuilding: '303C', streetArea: 'Camp', city: 'Pune', pinCode: '411001',
      })
    ).body.data;

    const addrNo = (
      await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyerNo.token}`).send({
        label: 'HOME', houseBuilding: '404D', streetArea: 'Deccan', city: 'Pune', pinCode: '411002',
      })
    ).body.data;

    // A. Default coverage MUST fail-closed (unconfigured PINs rejected!)
    const failClosedQuote = await api
      .post('/api/v1/buyer/checkout/quote')
      .set('Authorization', `Bearer ${buyerA1.token}`)
      .send({
        addressId: addr411001.id,
        items: [{ ownershipType: 'DAIRY_STORE', productId: paneer.id, quantity: 1 }],
      });
    assert.equal(failClosedQuote.status, 200);
    assert.equal(failClosedQuote.body.data.canProceed, false);
    assert.equal(failClosedQuote.body.data.sellerGroups[0].isDeliverable, false);

    // B. Configure independent delivery policies:
    // Dairy A serves 411001 & 411002, delivery charge ₹20, tax 5%, subscriptions ON
    await api.put('/api/v1/dairy-store/delivery-policy').set('Authorization', `Bearer ${adminA}`).send({
      deliveryEnabled: true,
      serviceablePinCodes: ['411001', '411002'],
      codEnabled: true,
      onlinePaymentEnabled: false,
      deliveryCharge: 20,
      taxRatePercent: 5,
      subscriptionsEnabled: true,
      slots: [{ code: 'MORNING', label: 'Morning 6–8 AM', startTime: '06:00', endTime: '08:00', isActive: true }],
    });

    // Central Store serves ONLY 411001 (NOT 411002!)
    await api.put('/api/v1/platform/central-store/delivery-policy').set('Authorization', `Bearer ${saToken}`).send({
      deliveryEnabled: true,
      serviceablePinCodes: ['411001'],
      codEnabled: true,
      onlinePaymentEnabled: false,
      deliveryCharge: 40,
      taxRatePercent: 0,
      subscriptionsEnabled: false,
      slots: [{ code: 'STANDARD', label: 'Standard 10 AM–6 PM', startTime: '10:00', endTime: '18:00', isActive: true }],
    });

    // NO Dairy serves 411002 for Milk (Milk works even when hasOwnShop = false!)
    const noPolicyRes = await api.put('/api/v1/dairy-store/delivery-policy').set('Authorization', `Bearer ${adminNo}`).send({
      deliveryEnabled: true,
      serviceablePinCodes: ['411002'],
      codEnabled: true,
      onlinePaymentEnabled: false,
      subscriptionsEnabled: true,
    });
    assert.equal(noPolicyRes.status, 200);

    // Mixed-seller coverage mismatch: Dairy A covers 411002, Central Store does NOT!
    const mismatchQuote = await api
      .post('/api/v1/buyer/checkout/quote')
      .set('Authorization', `Bearer ${buyerA1.token}`)
      .send({
        addressId: addr411002.id,
        items: [
          { ownershipType: 'DAIRY_STORE', productId: paneer.id, quantity: 1 },
          { ownershipType: 'DFARM_STORE', productId: centralGhee.id, quantity: 1 },
        ],
      });
    assert.equal(mismatchQuote.status, 200);
    assert.equal(mismatchQuote.body.data.canProceed, false);
    assert.equal(mismatchQuote.body.data.sellerGroups.find((g) => g.sellerType === 'DAIRY').isDeliverable, true);
    assert.equal(mismatchQuote.body.data.sellerGroups.find((g) => g.sellerType === 'DFARM_STORE').isDeliverable, false);

    // NO Dairy Buyer can still order Cow Milk!
    const noMilkHome = await api.get('/api/v1/buyer/catalog/home').set('Authorization', `Bearer ${buyerNo.token}`);
    const noCowMilk = noMilkHome.body.data.dairyMilk.find((m) => m.milkCategory === 'COW');
    const noMilkOrder = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerNo.token}`)
      .send({
        idempotencyKey: 'no-dairy-milk-1',
        addressId: addrNo.id,
        paymentMethod: 'COD',
        items: [{ ownershipType: 'DAIRY_MILK', productId: noCowMilk.id, quantity: 2 }],
      });
    assert.equal(noMilkOrder.status, 201);
    assert.equal(noMilkOrder.body.data.sellerOrders.length, 1);
    assert.equal(noMilkOrder.body.data.sellerOrders[0].sellerType, 'DAIRY');

    // Price change detection: expectedUnitPrice 90 vs actual 100 → 409 until confirmPriceChanges: true
    const priceDriftRes = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA1.token}`)
      .send({
        idempotencyKey: 'price-drift-check-1',
        addressId: addr411001.id,
        paymentMethod: 'COD',
        items: [{ ownershipType: 'DAIRY_STORE', productId: paneer.id, quantity: 1, expectedUnitPrice: 90 }],
      });
    assert.equal(priceDriftRes.status, 409);
    assert.equal(priceDriftRes.body?.code || priceDriftRes.body?.error?.code, 'PRICE_CHANGED_RECONFIRM_REQUIRED');

    // ONLINE payment truthfully unavailable when unconfigured!
    const origProv = process.env.BUYER_PAYMENT_PROVIDER;
    const origSec = process.env.BUYER_PAYMENT_WEBHOOK_SECRET;
    delete process.env.BUYER_PAYMENT_PROVIDER;
    delete process.env.BUYER_PAYMENT_WEBHOOK_SECRET;
    const onlineUnavail = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA1.token}`)
      .send({
        idempotencyKey: 'online-unavail-1',
        addressId: addr411001.id,
        paymentMethod: 'ONLINE',
        items: [{ ownershipType: 'DAIRY_STORE', productId: paneer.id, quantity: 1 }],
      });
    assert.equal(onlineUnavail.status, 503);
    assert.equal(onlineUnavail.body?.code || onlineUnavail.body?.error?.code, 'PAYMENT_PROVIDER_NOT_CONFIGURED');

    // Mixed-seller checkout (DAIRY_MILK + DAIRY_STORE + DFARM_STORE) → splits into 2 seller orders!
    const homeA = await api.get('/api/v1/buyer/catalog/home').set('Authorization', `Bearer ${buyerA1.token}`);
    const cowMilkA = homeA.body.data.dairyMilk.find((m) => m.milkCategory === 'COW');

    const mixedPayload = {
      idempotencyKey: 'mixed-chk-001',
      addressId: addr411001.id,
      paymentMethod: 'COD',
      selectedSlots: { DAIRY: 'MORNING', DFARM_STORE: 'STANDARD' },
      confirmPriceChanges: true,
      items: [
        { ownershipType: 'DAIRY_MILK', productId: cowMilkA.id, quantity: 1 }, // 60
        { ownershipType: 'DAIRY_STORE', productId: paneer.id, quantity: 2 },   // 200 -> subtotal 260, tax 13, del 20 = 293
        { ownershipType: 'DFARM_STORE', productId: centralGhee.id, quantity: 1 }, // 600, del 40 = 640
      ],
    };

    const placed = await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyerA1.token}`).send(mixedPayload);
    assert.equal(placed.status, 201);
    assert.equal(placed.body.data.isDuplicate, false);
    assert.equal(placed.body.data.sellerOrders.length, 2);
    const dairyOrd = placed.body.data.sellerOrders.find((o) => o.sellerType === 'DAIRY');
    const centralOrd = placed.body.data.sellerOrders.find((o) => o.sellerType === 'DFARM_STORE');
    assert.equal(dairyOrd.organizationId, yesA.orgId);
    assert.equal(dairyOrd.items.length, 2);
    assert.equal(dairyOrd.totalAmount, 293);
    assert.equal(centralOrd.organizationId, null);
    assert.equal(centralOrd.items.length, 1);
    assert.equal(centralOrd.totalAmount, 640);
    assert.equal(placed.body.data.checkout.grandTotal, 933);

    // Idempotent replay: returns 200 isDuplicate: true, NO extra stock deduction!
    const replay = await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyerA1.token}`).send(mixedPayload);
    assert.equal(replay.status, 200);
    assert.equal(replay.body.data.isDuplicate, true);
    assert.equal(replay.body.data.checkout.id, placed.body.data.checkout.id);
    const paneerAfter = (await api.get(`/api/v1/dairy-store/products/${paneer.id}`).set('Authorization', `Bearer ${adminA}`)).body.data;
    assert.equal(paneerAfter.stockQuantity, 3); // 5 - 2 = 3

    // Concurrent stock race on last unit (stock = 1): exactly 1 wins, 1 conflicts!
    const [race1, race2] = await Promise.all([
      api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyerA1.token}`).send({
        idempotencyKey: 'race-win-or-lose-1',
        addressId: addr411001.id,
        paymentMethod: 'COD',
        items: [{ ownershipType: 'DAIRY_STORE', productId: lastUnit.id, quantity: 1 }],
      }),
      api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyerA2.token}`).send({
        idempotencyKey: 'race-win-or-lose-2',
        addressId: addrA2.id,
        paymentMethod: 'COD',
        items: [{ ownershipType: 'DAIRY_STORE', productId: lastUnit.id, quantity: 1 }],
      }),
    ]);
    const statuses = [race1.status, race2.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    // Seller & Buyer isolation checks
    assert.equal((await api.get(`/api/v1/dairy-store/orders/${dairyOrd.id}`).set('Authorization', `Bearer ${adminB}`)).status, 404);
    assert.equal((await api.get(`/api/v1/dairy-store/orders/${centralOrd.id}`).set('Authorization', `Bearer ${adminA}`)).status, 404);
    assert.equal((await api.get(`/api/v1/platform/central-store/orders`).set('Authorization', `Bearer ${adminA}`)).status, 403);
    assert.equal((await api.get(`/api/v1/buyer/orders/${dairyOrd.id}`).set('Authorization', `Bearer ${buyerA2.token}`)).status, 404);
    assert.equal((await api.post(`/api/v1/buyer/orders/${dairyOrd.id}/cancel`).set('Authorization', `Bearer ${buyerA2.token}`)).status, 404);
    assert.equal((await api.get('/api/v1/buyer/checkouts').set('Authorization', `Bearer ${farmerA.customerToken}`)).status, 403);

    // Invalid jump PLACED -> DELIVERED rejected (409)
    const badJump = await api
      .post(`/api/v1/dairy-store/orders/${dairyOrd.id}/status`)
      .set('Authorization', `Bearer ${adminA}`)
      .send({ status: 'DELIVERED' });
    assert.equal(badJump.status, 409);

    // Valid Dairy lifecycle: PLACED -> ACCEPTED -> PREPARING -> READY_FOR_DISPATCH -> OUT_FOR_DELIVERY -> DELIVERED
    for (const s of ['ACCEPTED', 'PREPARING', 'READY_FOR_DISPATCH', 'OUT_FOR_DELIVERY', 'DELIVERED']) {
      const step = await api
        .post(`/api/v1/dairy-store/orders/${dairyOrd.id}/status`)
        .set('Authorization', `Bearer ${adminA}`)
        .send({ status: s });
      assert.equal(step.status, 200);
      assert.equal(step.body.data.orderStatus, s);
    }

    // COD confirmation
    const codOk = await api
      .post(`/api/v1/dairy-store/orders/${dairyOrd.id}/cod-collected`)
      .set('Authorization', `Bearer ${adminA}`);
    assert.equal(codOk.status, 200);
    assert.equal(codOk.body.data.paymentStatus, 'COD_COLLECTED');

    // Cancel ONLY Central Store sibling order → parent becomes PARTIALLY_CANCELLED & restores stock strictly ONCE
    const cancelCentral = await api
      .post(`/api/v1/buyer/orders/${centralOrd.id}/cancel`)
      .set('Authorization', `Bearer ${buyerA1.token}`)
      .send({ reason: 'Changed mind on ghee' });
    assert.equal(cancelCentral.status, 200);
    assert.equal(cancelCentral.body.data.orderStatus, 'CANCELLED');

    const parentAfterCancel = (await api.get(`/api/v1/buyer/checkouts/${placed.body.data.checkout.id}`).set('Authorization', `Bearer ${buyerA1.token}`)).body.data;
    assert.equal(parentAfterCancel.checkout.checkoutStatus, 'PARTIALLY_CANCELLED');
    assert.equal(parentAfterCancel.sellerOrders.find((o) => o.id === dairyOrd.id).orderStatus, 'DELIVERED');

    // Central stock restored from 9 -> 10
    const gheeRestored = (await api.get('/api/v1/platform/central-store/products').set('Authorization', `Bearer ${saToken}`)).body.data.products.find((p) => p.id === centralGhee.id);
    assert.equal(gheeRestored.stockQuantity, 10);

    // Calling idempotent release helper again MUST NOT restore stock twice!
    const { buyerOrderService } = await import('../dist/application/services/BuyerOrderService.js');
    const restoredAgain = await buyerOrderService.releaseOrderReservationsIdempotent(centralOrd.id, 'Duplicate release test');
    assert.equal(restoredAgain, 0);
    const gheeStill10 = (await api.get('/api/v1/platform/central-store/products').set('Authorization', `Bearer ${saToken}`)).body.data.products.find((p) => p.id === centralGhee.id);
    assert.equal(gheeStill10.stockQuantity, 10);

    // Notifications routed strictly to each actor
    const buyerNotifs = await api.get('/api/v1/buyer/notifications').set('Authorization', `Bearer ${buyerA1.token}`);
    assert.equal(buyerNotifs.body.supported, true);
    assert.ok(buyerNotifs.body.data.length >= 2);
    const firstNotifId = buyerNotifs.body.data[0].id;
    assert.equal((await api.post(`/api/v1/buyer/notifications/${firstNotifId}/read`).set('Authorization', `Bearer ${buyerA1.token}`)).status, 200);

    const dairyANotifs = await api.get('/api/v1/dairy-store/notifications').set('Authorization', `Bearer ${adminA}`);
    const dairyBNotifs = await api.get('/api/v1/dairy-store/notifications').set('Authorization', `Bearer ${adminB}`);
    const platNotifs = await api.get('/api/v1/platform/central-store/notifications').set('Authorization', `Bearer ${saToken}`);
    assert.ok(dairyANotifs.body.data.some((n) => n.message.includes('293')));
    assert.equal(dairyBNotifs.body.data.length, 0);
    assert.ok(platNotifs.body.data.some((n) => n.message.includes('640')));

    // Subscriptions: create -> pause -> resume -> skip -> scheduler idempotency
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const subRes = await api.post('/api/v1/buyer/subscriptions').set('Authorization', `Bearer ${buyerA1.token}`).send({
      sourceType: 'DAIRY_MILK',
      productId: cowMilkA.id,
      quantity: 1,
      frequency: 'DAILY',
      addressId: addr411001.id,
      startDate: tomorrow,
      deliverySlotCode: 'MORNING',
    });
    assert.equal(subRes.status, 201);
    const sub = subRes.body.data;
    assert.equal(sub.paymentMethod, 'COD');
    assert.equal((await api.post(`/api/v1/buyer/subscriptions/${sub.id}/pause`).set('Authorization', `Bearer ${buyerA1.token}`)).body.data.status, 'PAUSED');
    assert.equal((await api.post(`/api/v1/buyer/subscriptions/${sub.id}/resume`).set('Authorization', `Bearer ${buyerA1.token}`)).body.data.status, 'ACTIVE');
    const run1 = await api.post('/api/v1/platform/central-store/scheduler/run-subscriptions').set('Authorization', `Bearer ${saToken}`).send({ date: tomorrow });
    assert.equal(run1.status, 200);
    assert.equal(run1.body.data.ordersCreated, 1);
    const run2 = await api.post('/api/v1/platform/central-store/scheduler/run-subscriptions').set('Authorization', `Bearer ${saToken}`).send({ date: tomorrow });
    assert.equal(run2.body.data.ordersCreated, 0); // Idempotent!

    // Restore env vars (already unset)
    if (origProv !== undefined) process.env.BUYER_PAYMENT_PROVIDER = origProv;
    if (origSec !== undefined) process.env.BUYER_PAYMENT_WEBHOOK_SECRET = origSec;
  });

  it('3. Verifies HMAC-SHA256 payment webhooks, replay protection, late-webhook safety, expired reservation release & honest refund state', async () => {
    const dairy = await seedIsolatedDairyTenant('P5PAY');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id = $1;`, [dairy.orgId]);
    const saToken = await seedPlatformAdmin();
    const admin = await seedDairyAdmin(dairy);
    const buyer = await seedBuyer(dairy, 'Pay Buyer');

    const prevProv = process.env.BUYER_PAYMENT_PROVIDER;
    const prevSec = process.env.BUYER_PAYMENT_WEBHOOK_SECRET;
    process.env.BUYER_PAYMENT_PROVIDER = 'TEST_GW';
    process.env.BUYER_PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-1234567890';

    try {
      const prodRes = await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${admin}`).send({
        name: 'Online Butter', sku: 'P5-BUT', sellingPrice: 250, unit: 'PACK', openingStock: 5,
      });
      assert.equal(prodRes.status, 201, `prodRes failed: ${prodRes.status} ${JSON.stringify(prodRes.body)}`);
      const prod = prodRes.body.data;

      const polRes = await api.put('/api/v1/dairy-store/delivery-policy').set('Authorization', `Bearer ${admin}`).send({
        deliveryEnabled: true,
        serviceablePinCodes: ['411005'],
        codEnabled: false,
        onlinePaymentEnabled: true,
      });
      assert.equal(polRes.status, 200, `polRes failed: ${polRes.status} ${JSON.stringify(polRes.body)}`);

      const addrRes = await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyer.token}`).send({
        label: 'HOME', houseBuilding: '10A', streetArea: 'Aundh', city: 'Pune', pinCode: '411005',
      });
      assert.equal(addrRes.status, 201, `addrRes failed: ${addrRes.status} ${JSON.stringify(addrRes.body)}`);
      const addr = addrRes.body.data;

      const onlinePlaced = await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyer.token}`).send({
        idempotencyKey: 'online-pay-chk-1',
        addressId: addr.id,
        paymentMethod: 'ONLINE',
        items: [{ ownershipType: 'DAIRY_STORE', productId: prod.id, quantity: 1 }],
      });
      assert.equal(onlinePlaced.status, 201);
      assert.equal(onlinePlaced.body.data.checkout.checkoutStatus, 'PENDING_PAYMENT');
      const chkId = onlinePlaced.body.data.checkout.id;
      const ordId = onlinePlaced.body.data.sellerOrders[0].id;

      const txRow = (await controlDb.query(`SELECT provider_order_ref FROM buyer_payment_transactions WHERE checkout_id = $1;`, [chkId])).rows[0];
      const evtBody = {
        eventId: 'evt-p5-cap-1',
        eventType: 'payment.captured',
        providerOrderRef: txRow.provider_order_ref,
        providerPaymentRef: 'pay_test_001',
        amount: 250,
        currency: 'INR',
        outcome: 'CAPTURED',
      };

      // Invalid signature -> 401
      const badSig = await api.post('/api/v1/webhooks/buyer-payments').set('x-dfarm-payment-signature', 'deadbeef').send(evtBody);
      assert.equal(badSig.status, 401);

      // Amount mismatch -> 400
      const wrongAmt = { ...evtBody, eventId: 'evt-wrong-amt', amount: 1 };
      const wrongAmtRes = await api
        .post('/api/v1/webhooks/buyer-payments')
        .set('x-dfarm-payment-signature', signWebhookBody(wrongAmt, process.env.BUYER_PAYMENT_WEBHOOK_SECRET))
        .send(wrongAmt);
      assert.equal(wrongAmtRes.status, 400);

      // Valid webhook -> 200 & marks PAID + PLACED
      const validSig = signWebhookBody(evtBody, process.env.BUYER_PAYMENT_WEBHOOK_SECRET);
      const okWh = await api.post('/api/v1/webhooks/buyer-payments').set('x-dfarm-payment-signature', validSig).send(evtBody);
      assert.equal(okWh.status, 200);
      assert.equal(okWh.body.data.status, 'CAPTURED');

      // Duplicate replay -> ignored idempotently
      const dupWh = await api.post('/api/v1/webhooks/buyer-payments').set('x-dfarm-payment-signature', validSig).send(evtBody);
      assert.equal(dupWh.status, 200);
      assert.equal(dupWh.body.data.duplicate, true);

      // Refund cap & honest INITIATED status (never fakes COMPLETED)
      const overRefund = await api
        .post(`/api/v1/dairy-store/orders/${ordId}/refund`)
        .set('Authorization', `Bearer ${admin}`)
        .send({ amount: 999, reason: 'Over cap', idempotencyKey: 'ref-over-1' });
      assert.equal(overRefund.status, 400);

      const okRefund = await api
        .post(`/api/v1/dairy-store/orders/${ordId}/refund`)
        .set('Authorization', `Bearer ${admin}`)
        .send({ amount: 100, reason: 'Partial refund', idempotencyKey: 'ref-ok-1' });
      assert.equal(okRefund.status, 201);
      assert.equal(okRefund.body.data.refund.status, 'INITIATED');

      // Expired reservation release safety
      const onlineExp = await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyer.token}`).send({
        idempotencyKey: 'online-pay-exp-1',
        addressId: addr.id,
        paymentMethod: 'ONLINE',
        items: [{ ownershipType: 'DAIRY_STORE', productId: prod.id, quantity: 1 }],
      });
      const expOrdId = onlineExp.body.data.sellerOrders[0].id;
      const expChkId = onlineExp.body.data.checkout.id;
      await controlDb.query(
        `UPDATE buyer_inventory_reservations SET expires_at = NOW() - INTERVAL '10 minutes' WHERE seller_order_id = $1;`,
        [expOrdId]
      );
      const rel = await api.post('/api/v1/platform/central-store/scheduler/release-expired').set('Authorization', `Bearer ${saToken}`);
      assert.equal(rel.status, 200);
      assert.ok(rel.body.data.expiredOrders >= 1);

      // Late webhook after expiry/cancel must NOT resurrect order
      const expTx = (await controlDb.query(`SELECT provider_order_ref FROM buyer_payment_transactions WHERE checkout_id = $1;`, [expChkId])).rows[0];
      const lateBody = {
        eventId: 'evt-late-1',
        eventType: 'payment.captured',
        providerOrderRef: expTx.provider_order_ref,
        providerPaymentRef: 'pay_late_1',
        amount: 250,
        currency: 'INR',
        outcome: 'CAPTURED',
      };
      const lateRes = await api
        .post('/api/v1/webhooks/buyer-payments')
        .set('x-dfarm-payment-signature', signWebhookBody(lateBody, process.env.BUYER_PAYMENT_WEBHOOK_SECRET))
        .send(lateBody);
      assert.equal(lateRes.status, 200);
      assert.equal(lateRes.body.data.status, 'LATE_PAYMENT_NEEDS_REFUND');
    } finally {
      if (prevProv === undefined) delete process.env.BUYER_PAYMENT_PROVIDER;
      else process.env.BUYER_PAYMENT_PROVIDER = prevProv;
      if (prevSec === undefined) delete process.env.BUYER_PAYMENT_WEBHOOK_SECRET;
      else process.env.BUYER_PAYMENT_WEBHOOK_SECRET = prevSec;
    }
  });
});
