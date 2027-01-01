import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import {
  api,
  seedIsolatedDairyTenant,
  tokenService,
} from './test-harness.mjs';
import {
  MIGRATION_MANIFEST,
  MigrationTarget,
  resolveMigrationsDir,
  validateMigrationsDirectory,
} from '@dfarm/database';
import { db as controlDb } from '../dist/infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../dist/infrastructure/database/TenantDatabaseManager.js';
import { buyerOrderService } from '../dist/application/services/BuyerOrderService.js';
import {
  buyerStockCompensationService,
  fromMilliUnits,
  toMilliUnits,
} from '../dist/application/services/BuyerStockCompensationService.js';
import { platformSchedulerCoordinator } from '../dist/application/services/PlatformSchedulerCoordinator.js';

function createBarrier() {
  let release;
  const promise = new Promise((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

async function seedPlatformAdmin() {
  const id = crypto.randomUUID();
  const phone = `+9199${Math.floor(10000000 + Math.random() * 89999999)}`;
  await controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, NULL, $2, 'P23.2 Super Admin', $3, $4, 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE', NOW(), NOW());`,
    [id, `p232sa-${id.slice(0, 8)}`, `p232sa-${id.slice(0, 8)}@test.local`, phone]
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
     VALUES ($1, $2, $3, 'P23.2 Admin', $4, $5, $5, $5, 'DAIRY_ADMIN', 'DAIRY_ADMIN', 'ACTIVE', NOW(), NOW());`,
    [id, tenant.orgId, `p232adm-${id.slice(0, 8)}`, `p232adm-${id.slice(0, 8)}@test.local`, phone]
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

async function seedBuyer(tenant, name = 'Synthetic Buyer P23.2') {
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
  return { globalId, memId, phone, token, orgId: tenant.orgId };
}

function signWebhookBody(bodyObj, secret) {
  return crypto.createHmac('sha256', secret).update(JSON.stringify(bodyObj)).digest('hex');
}

async function setupOnlineDairy(prefix, pin, openingStock = 5) {
  const dairy = await seedIsolatedDairyTenant(prefix);
  await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id = $1;`, [dairy.orgId]);
  const admin = await seedDairyAdmin(dairy);
  const buyer = await seedBuyer(dairy, `${prefix} Buyer`);
  const prodRes = await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${admin}`).send({
    name: `${prefix} Product`,
    sku: `${prefix}-SKU`,
    sellingPrice: 200,
    unit: 'PACK',
    openingStock,
  });
  assert.equal(prodRes.status, 201, `prod failed: ${prodRes.status} ${JSON.stringify(prodRes.body)}`);
  const prod = prodRes.body.data;

  const polRes = await api.put('/api/v1/dairy-store/delivery-policy').set('Authorization', `Bearer ${admin}`).send({
    deliveryEnabled: true,
    serviceablePinCodes: [pin],
    codEnabled: true,
    onlinePaymentEnabled: true,
  });
  assert.equal(polRes.status, 200, `pol failed: ${polRes.status} ${JSON.stringify(polRes.body)}`);

  const addrRes = await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyer.token}`).send({
    label: 'HOME',
    houseBuilding: '10A',
    streetArea: 'Test Lane',
    city: 'Kolhapur',
    pinCode: pin,
  });
  assert.equal(addrRes.status, 201, `addr failed: ${addrRes.status} ${JSON.stringify(addrRes.body)}`);
  const addr = addrRes.body.data;
  return { dairy, admin, buyer, prod, addr };
}

async function getDairyState(dairy, productId) {
  const prod = (
    await dairy.tenantDb.query(
      `SELECT stock_quantity, version, availability_status FROM dairy_store_products WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
      [productId, dairy.orgId]
    )
  ).rows[0];
  const movs = (
    await dairy.tenantDb.query(
      `SELECT id, movement_type, delta_quantity, balance_before, balance_after, idempotency_key, reason
       FROM dairy_store_stock_movements
       WHERE organization_id = $1 AND product_id = $2
       ORDER BY created_at ASC;`,
      [dairy.orgId, productId]
    )
  ).rows;
  return {
    stockMilli: toMilliUnits(prod.stock_quantity),
    stock: fromMilliUnits(toMilliUnits(prod.stock_quantity)),
    version: Number(prod.version),
    availability: prod.availability_status,
    movements: movs,
  };
}

async function getCentralState(productId) {
  const prod = (
    await controlDb.query(
      `SELECT stock_quantity, version, availability_status FROM central_store_products WHERE id = $1 LIMIT 1;`,
      [productId]
    )
  ).rows[0];
  const movs = (
    await controlDb.query(
      `SELECT id, movement_type, delta_quantity, balance_before, balance_after, idempotency_key, reason
       FROM central_store_stock_movements
       WHERE product_id = $1
       ORDER BY created_at ASC;`,
      [productId]
    )
  ).rows;
  return {
    stockMilli: toMilliUnits(prod.stock_quantity),
    stock: fromMilliUnits(toMilliUnits(prod.stock_quantity)),
    version: Number(prod.version),
    availability: prod.availability_status,
    movements: movs,
  };
}

async function withSimulatedGateway(fn) {
  const prevProv = process.env.BUYER_PAYMENT_PROVIDER;
  const prevSec = process.env.BUYER_PAYMENT_WEBHOOK_SECRET;
  process.env.BUYER_PAYMENT_PROVIDER = 'OFFLINE_P232_GW';
  process.env.BUYER_PAYMENT_WEBHOOK_SECRET = 'p232-offline-hmac-secret-0123456789abcdef';
  try {
    return await fn(process.env.BUYER_PAYMENT_WEBHOOK_SECRET);
  } finally {
    if (prevProv === undefined) delete process.env.BUYER_PAYMENT_PROVIDER;
    else process.env.BUYER_PAYMENT_PROVIDER = prevProv;
    if (prevSec === undefined) delete process.env.BUYER_PAYMENT_WEBHOOK_SECRET;
    else process.env.BUYER_PAYMENT_WEBHOOK_SECRET = prevSec;
  }
}

describe('Phase 23.2 — Concurrency, Payment-Expiry Race, Durable Compensation, Ownership Parity & Reconciliation (OFFLINE pg-mem)', () => {
  it('0. Registers migrations 089 (CONTROL_PLANE) and 090 (TENANT_OPERATIONAL) cleanly with manifest validation', () => {
    const m089 = MIGRATION_MANIFEST.find((m) => m.version === '089');
    const m090 = MIGRATION_MANIFEST.find((m) => m.version === '090');
    assert.ok(m089 && m089.target === MigrationTarget.CONTROL_PLANE);
    assert.ok(m090 && m090.target === MigrationTarget.TENANT_OPERATIONAL);
    const dir = resolveMigrationsDir(path.resolve(process.cwd()));
    const validated = validateMigrationsDirectory(dir);
    assert.equal(validated.quarantinedEntries, 1);
    assert.ok(validated.activeEntries >= 86);
  });

  it('1. R1: CAPTURED webhook vs expiry scheduler (both orderings, controlled barriers — zero paid order with released stock)', async () => {
    await withSimulatedGateway(async (secret) => {
      // --- Ordering A: Scheduler selects expired reservation, pauses, CAPTURED wins, scheduler resumes ---
      const ctxA = await setupOnlineDairy('P232R1A', '416201', 5);
      const placedA = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${ctxA.buyer.token}`).send({
          idempotencyKey: 'p232-r1a-1',
          addressId: ctxA.addr.id,
          paymentMethod: 'ONLINE',
          items: [{ ownershipType: 'DAIRY_STORE', productId: ctxA.prod.id, quantity: 1 }],
        })
      ).body.data;
      const ordIdA = placedA.sellerOrders[0].id;
      const txRefA = (
        await controlDb.query(`SELECT provider_order_ref FROM buyer_payment_transactions WHERE checkout_id = $1;`, [placedA.checkout.id])
      ).rows[0].provider_order_ref;
      await controlDb.query(
        `UPDATE buyer_inventory_reservations SET expires_at = NOW() - INTERVAL '5 minutes' WHERE seller_order_id = $1;`,
        [ordIdA]
      );

      const selectedBarrier = createBarrier();
      const resumeScheduler = createBarrier();
      const origQuery = controlDb.query.bind(controlDb);
      let pausedOnce = false;
      controlDb.query = async (sql, params) => {
        const res = await origQuery(sql, params);
        if (
          !pausedOnce &&
          typeof sql === 'string' &&
          sql.includes('SELECT DISTINCT seller_order_id') &&
          sql.includes('buyer_inventory_reservations')
        ) {
          pausedOnce = true;
          selectedBarrier.release();
          await resumeScheduler.promise;
        }
        return res;
      };

      const schedPromiseA = buyerOrderService.releaseExpiredReservationsOnce();
      await selectedBarrier.promise;
      controlDb.query = origQuery; // let webhook use normal DB queries

      const capBodyA = {
        eventId: 'evt-p232-r1a-cap',
        eventType: 'payment.captured',
        providerOrderRef: txRefA,
        providerPaymentRef: 'pay_r1a_1',
        amount: 200,
        currency: 'INR',
        outcome: 'CAPTURED',
      };
      const capResA = await api
        .post('/api/v1/webhooks/buyer-payments')
        .set('x-dfarm-payment-signature', signWebhookBody(capBodyA, secret))
        .send(capBodyA);
      assert.equal(capResA.status, 200);
      assert.equal(capResA.body.data.status, 'CAPTURED');

      resumeScheduler.release();
      const schedOutA = await schedPromiseA;
      assert.equal(schedOutA.expiredOrders, 0);
      assert.ok(schedOutA.skippedOrders >= 1);

      const ordA = (await controlDb.query(`SELECT order_status, payment_status FROM buyer_seller_orders WHERE id = $1;`, [ordIdA])).rows[0];
      const resvA = (await controlDb.query(`SELECT status, expires_at FROM buyer_inventory_reservations WHERE seller_order_id = $1;`, [ordIdA])).rows[0];
      const stateA = await getDairyState(ctxA.dairy, ctxA.prod.id);
      const compA = await controlDb.query(`SELECT id FROM buyer_stock_compensation_jobs WHERE seller_order_id = $1;`, [ordIdA]);
      assert.equal(ordA.order_status, 'PLACED');
      assert.equal(ordA.payment_status, 'PAID');
      assert.equal(resvA.status, 'COMMITTED');
      assert.equal(resvA.expires_at, null);
      assert.equal(stateA.stock, '4.000');
      assert.equal(stateA.movements.filter((m) => m.movement_type === 'STOCK_IN').length, 0);
      assert.equal(compA.rows.length, 0);

      // --- Ordering B: Scheduler expires reservation first, then late CAPTURED webhook arrives ---
      const ctxB = await setupOnlineDairy('P232R1B', '416202', 5);
      const placedB = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${ctxB.buyer.token}`).send({
          idempotencyKey: 'p232-r1b-1',
          addressId: ctxB.addr.id,
          paymentMethod: 'ONLINE',
          items: [{ ownershipType: 'DAIRY_STORE', productId: ctxB.prod.id, quantity: 1 }],
        })
      ).body.data;
      const ordIdB = placedB.sellerOrders[0].id;
      const chkIdB = placedB.checkout.id;
      const txRefB = (
        await controlDb.query(`SELECT provider_order_ref FROM buyer_payment_transactions WHERE checkout_id = $1;`, [chkIdB])
      ).rows[0].provider_order_ref;
      await controlDb.query(
        `UPDATE buyer_inventory_reservations SET expires_at = NOW() - INTERVAL '5 minutes' WHERE seller_order_id = $1;`,
        [ordIdB]
      );

      const schedOutB = await buyerOrderService.releaseExpiredReservationsOnce();
      assert.equal(schedOutB.expiredOrders, 1);

      const capBodyB = {
        eventId: 'evt-p232-r1b-late-cap',
        eventType: 'payment.captured',
        providerOrderRef: txRefB,
        providerPaymentRef: 'pay_r1b_late',
        amount: 200,
        currency: 'INR',
        outcome: 'CAPTURED',
      };
      const capResB = await api
        .post('/api/v1/webhooks/buyer-payments')
        .set('x-dfarm-payment-signature', signWebhookBody(capBodyB, secret))
        .send(capBodyB);
      assert.equal(capResB.status, 200);
      assert.equal(capResB.body.data.status, 'LATE_PAYMENT_NEEDS_REFUND');

      const ordB = (await controlDb.query(`SELECT order_status, payment_status FROM buyer_seller_orders WHERE id = $1;`, [ordIdB])).rows[0];
      const txB = (await controlDb.query(`SELECT status FROM buyer_payment_transactions WHERE checkout_id = $1;`, [chkIdB])).rows[0];
      const resvB = (await controlDb.query(`SELECT status FROM buyer_inventory_reservations WHERE seller_order_id = $1;`, [ordIdB])).rows[0];
      const stateB = await getDairyState(ctxB.dairy, ctxB.prod.id);
      const compB = await controlDb.query(`SELECT status FROM buyer_stock_compensation_jobs WHERE seller_order_id = $1;`, [ordIdB]);
      assert.equal(ordB.order_status, 'CANCELLED');
      assert.notEqual(ordB.payment_status, 'PAID');
      assert.equal(txB.status, 'REFUND_PENDING');
      assert.equal(resvB.status, 'RELEASED');
      assert.equal(stateB.stock, '5.000');
      assert.equal(stateB.movements.filter((m) => m.movement_type === 'STOCK_IN').length, 1);
      assert.equal(compB.rows[0].status, 'COMPLETED');
    });
  });

  it('2. FAILED webhook vs expiry scheduler (both orderings) keeps order/payment/reservation/stock strictly consistent', async () => {
    await withSimulatedGateway(async (secret) => {
      // A. FAILED webhook commits while scheduler pauses before tx; scheduler then releases expired reservation cleanly
      const ctxA = await setupOnlineDairy('P232F1', '416203', 5);
      const placedA = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${ctxA.buyer.token}`).send({
          idempotencyKey: 'p232-f1-1',
          addressId: ctxA.addr.id,
          paymentMethod: 'ONLINE',
          items: [{ ownershipType: 'DAIRY_STORE', productId: ctxA.prod.id, quantity: 2 }],
        })
      ).body.data;
      const ordIdA = placedA.sellerOrders[0].id;
      const txRefA = (
        await controlDb.query(`SELECT provider_order_ref FROM buyer_payment_transactions WHERE checkout_id = $1;`, [placedA.checkout.id])
      ).rows[0].provider_order_ref;
      await controlDb.query(
        `UPDATE buyer_inventory_reservations SET expires_at = NOW() - INTERVAL '5 minutes' WHERE seller_order_id = $1;`,
        [ordIdA]
      );

      const paused = createBarrier();
      const resume = createBarrier();
      const origQuery = controlDb.query.bind(controlDb);
      let tripped = false;
      controlDb.query = async (sql, params) => {
        const res = await origQuery(sql, params);
        if (!tripped && typeof sql === 'string' && sql.includes('SELECT DISTINCT seller_order_id') && sql.includes('buyer_inventory_reservations')) {
          tripped = true;
          paused.release();
          await resume.promise;
        }
        return res;
      };
      const schedPromise = buyerOrderService.releaseExpiredReservationsOnce();
      await paused.promise;
      controlDb.query = origQuery;

      const failBody = {
        eventId: 'evt-p232-f1',
        eventType: 'payment.failed',
        providerOrderRef: txRefA,
        amount: 400,
        currency: 'INR',
        outcome: 'FAILED',
      };
      const failWh = await api
        .post('/api/v1/webhooks/buyer-payments')
        .set('x-dfarm-payment-signature', signWebhookBody(failBody, secret))
        .send(failBody);
      assert.equal(failWh.status, 200);
      assert.equal(failWh.body.data.status, 'FAILED');

      resume.release();
      const outA = await schedPromise;
      assert.equal(outA.expiredOrders, 1);

      const ordA = (await controlDb.query(`SELECT order_status, payment_status FROM buyer_seller_orders WHERE id = $1;`, [ordIdA])).rows[0];
      const resvA = (await controlDb.query(`SELECT status FROM buyer_inventory_reservations WHERE seller_order_id = $1;`, [ordIdA])).rows[0];
      const stateA = await getDairyState(ctxA.dairy, ctxA.prod.id);
      assert.equal(ordA.order_status, 'CANCELLED');
      assert.equal(ordA.payment_status, 'FAILED');
      assert.equal(resvA.status, 'RELEASED');
      assert.equal(stateA.stock, '5.000');
      assert.equal(stateA.movements.filter((m) => m.movement_type === 'STOCK_IN').length, 1);

      // B. Late FAILED webhook after expiry returns IGNORED_AFTER_CANCEL
      const lateFailBody = {
        eventId: 'evt-p232-f1-late',
        eventType: 'payment.failed',
        providerOrderRef: txRefA,
        amount: 400,
        currency: 'INR',
        outcome: 'FAILED',
      };
      const lateFailRes = await api
        .post('/api/v1/webhooks/buyer-payments')
        .set('x-dfarm-payment-signature', signWebhookBody(lateFailBody, secret))
        .send(lateFailBody);
      assert.equal(lateFailRes.status, 200);
      assert.equal(lateFailRes.body.data.status, 'IGNORED_AFTER_CANCEL');
    });
  });

  it('3. Two concurrent expiry workers release an expired reservation strictly once', async () => {
    await withSimulatedGateway(async () => {
      const ctx = await setupOnlineDairy('P232EXP2', '416204', 5);
      const placed = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${ctx.buyer.token}`).send({
          idempotencyKey: 'p232-exp2-1',
          addressId: ctx.addr.id,
          paymentMethod: 'ONLINE',
          items: [{ ownershipType: 'DAIRY_STORE', productId: ctx.prod.id, quantity: 2 }],
        })
      ).body.data;
      const ordId = placed.sellerOrders[0].id;
      await controlDb.query(
        `UPDATE buyer_inventory_reservations SET expires_at = NOW() - INTERVAL '10 minutes' WHERE seller_order_id = $1;`,
        [ordId]
      );

      // Barrier ensures BOTH workers read the same candidate row before either commits its release tx
      const bothSelected = createBarrier();
      const origQuery = controlDb.query.bind(controlDb);
      let selCount = 0;
      controlDb.query = async (sql, params) => {
        const res = await origQuery(sql, params);
        if (typeof sql === 'string' && sql.includes('SELECT DISTINCT seller_order_id') && sql.includes('buyer_inventory_reservations')) {
          selCount += 1;
          if (selCount >= 2) {
            controlDb.query = origQuery;
            bothSelected.release();
          } else {
            await bothSelected.promise;
          }
        }
        return res;
      };

      let r1;
      let r2;
      try {
        [r1, r2] = await Promise.all([
          buyerOrderService.releaseExpiredReservationsOnce(),
          buyerOrderService.releaseExpiredReservationsOnce(),
        ]);
      } finally {
        controlDb.query = origQuery;
      }

      assert.equal(r1.expiredOrders + r2.expiredOrders, 1);
      assert.ok(r1.skippedOrders + r2.skippedOrders >= 1);

      const state = await getDairyState(ctx.dairy, ctx.prod.id);
      assert.equal(state.stock, '5.000');
      assert.equal(state.movements.filter((m) => m.movement_type === 'STOCK_IN').length, 1);

      const jobs = await controlDb.query(`SELECT id, status FROM buyer_stock_compensation_jobs WHERE seller_order_id = $1;`, [ordId]);
      assert.equal(jobs.rows.length, 1);
      assert.equal(jobs.rows[0].status, 'COMPLETED');

      const hist = await controlDb.query(
        `SELECT new_status FROM buyer_order_status_history WHERE seller_order_id = $1 AND new_status = 'CANCELLED';`,
        [ordId]
      );
      assert.equal(hist.rows.length, 1);
    });
  });

  it('4. Duplicate CAPTURED and duplicate FAILED webhooks (same & distinct eventIds) are strictly idempotent', async () => {
    await withSimulatedGateway(async (secret) => {
      const ctx = await setupOnlineDairy('P232DUPWH', '416205', 5);
      const pCap = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${ctx.buyer.token}`).send({
          idempotencyKey: 'p232-dupwh-cap',
          addressId: ctx.addr.id,
          paymentMethod: 'ONLINE',
          items: [{ ownershipType: 'DAIRY_STORE', productId: ctx.prod.id, quantity: 1 }],
        })
      ).body.data;
      const txCap = (
        await controlDb.query(`SELECT provider_order_ref FROM buyer_payment_transactions WHERE checkout_id = $1;`, [pCap.checkout.id])
      ).rows[0].provider_order_ref;

      const capBody = {
        eventId: 'evt-p232-dup-cap-1',
        eventType: 'payment.captured',
        providerOrderRef: txCap,
        providerPaymentRef: 'pay_dup_1',
        amount: 200,
        currency: 'INR',
        outcome: 'CAPTURED',
      };
      const sigCap = signWebhookBody(capBody, secret);
      const [c1, c2] = await Promise.all([
        api.post('/api/v1/webhooks/buyer-payments').set('x-dfarm-payment-signature', sigCap).send(capBody),
        api.post('/api/v1/webhooks/buyer-payments').set('x-dfarm-payment-signature', sigCap).send(capBody),
      ]);
      assert.equal(c1.status, 200);
      assert.equal(c2.status, 200);
      assert.deepEqual([c1.body.data.status, c2.body.data.status].sort(), ['CAPTURED', 'DUPLICATE_IGNORED']);

      // Distinct eventId CAPTURED replay -> ALREADY_PAID
      const capBody2 = { ...capBody, eventId: 'evt-p232-dup-cap-2' };
      const c3 = await api
        .post('/api/v1/webhooks/buyer-payments')
        .set('x-dfarm-payment-signature', signWebhookBody(capBody2, secret))
        .send(capBody2);
      assert.equal(c3.status, 200);
      assert.equal(c3.body.data.status, 'ALREADY_PAID');

      // Duplicate FAILED webhook
      const pFail = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${ctx.buyer.token}`).send({
          idempotencyKey: 'p232-dupwh-fail',
          addressId: ctx.addr.id,
          paymentMethod: 'ONLINE',
          items: [{ ownershipType: 'DAIRY_STORE', productId: ctx.prod.id, quantity: 1 }],
        })
      ).body.data;
      const txFail = (
        await controlDb.query(`SELECT provider_order_ref FROM buyer_payment_transactions WHERE checkout_id = $1;`, [pFail.checkout.id])
      ).rows[0].provider_order_ref;
      const failBody = {
        eventId: 'evt-p232-dup-fail-1',
        eventType: 'payment.failed',
        providerOrderRef: txFail,
        amount: 200,
        currency: 'INR',
        outcome: 'FAILED',
      };
      const sigFail = signWebhookBody(failBody, secret);
      const [f1, f2] = await Promise.all([
        api.post('/api/v1/webhooks/buyer-payments').set('x-dfarm-payment-signature', sigFail).send(failBody),
        api.post('/api/v1/webhooks/buyer-payments').set('x-dfarm-payment-signature', sigFail).send(failBody),
      ]);
      assert.equal(f1.status, 200);
      assert.equal(f2.status, 200);
      assert.deepEqual([f1.body.data.status, f2.body.data.status].sort(), ['DUPLICATE_IGNORED', 'FAILED']);

      const state = await getDairyState(ctx.dairy, ctx.prod.id);
      assert.equal(state.stock, '3.000'); // 5 - 1 - 1
      assert.equal(state.movements.filter((m) => m.movement_type === 'STOCK_IN').length, 0);
      const notifs = await controlDb.query(
        `SELECT COUNT(*)::int AS c FROM buyer_notification_outbox WHERE recipient_buyer_membership_id = $1 AND event_type = 'PAYMENT_CONFIRMED';`,
        [ctx.buyer.memId]
      );
      assert.equal(Number(notifs.rows[0].c), 1);
    });
  });

  it('5. R2: Compensation retry after DB unavailable, timeout, rollback, concurrent retry, monitoring API & permanent failure', async () => {
    const saToken = await seedPlatformAdmin();
    const ctx = await setupOnlineDairy('P232R2', '416206', 10);
    const otherDairy = await setupOnlineDairy('P232R2O', '416207', 5);

    // Deduct 2 units directly in tenant DB (simulating committed DAIRY_STORE deduction prior to control-plane fail)
    await ctx.dairy.tenantDb.query(
      `UPDATE dairy_store_products SET stock_quantity = 8.000, version = 2 WHERE id = $1 AND organization_id = $2;`,
      [ctx.prod.id, ctx.dairy.orgId]
    );
    await ctx.dairy.tenantDb.query(
      `INSERT INTO dairy_store_stock_movements (
         organization_id, product_id, movement_type, delta_quantity, balance_before, balance_after,
         previous_version, new_version, reason, idempotency_key
       ) VALUES ($1, $2, 'STOCK_OUT', -2.000, 10.000, 8.000, 1, 2, 'Simulated checkout', $3);`,
      [ctx.dairy.orgId, ctx.prod.id, `chk-out:sim-r2:${ctx.prod.id}`]
    );

    const origGetStrict = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);
    let injectedErr = Object.assign(new Error('connect ECONNREFUSED tenant-db'), { code: 'ECONNREFUSED' });
    tenantDbManager.getStrictTenantDb = async (orgId) => {
      if (orgId === ctx.dairy.orgId && injectedErr) {
        throw injectedErr;
      }
      return origGetStrict(orgId);
    };

    try {
      // Attempt 1: ECONNREFUSED -> durable PENDING intent recorded
      const compRes = await buyerOrderService.compensateRestoreStock([
        {
          attemptId: 'p232-r2-att-1',
          checkoutIdempotencyKey: 'p232-r2-chk-1',
          sourceType: 'DAIRY_STORE',
          organizationId: ctx.dairy.orgId,
          productId: ctx.prod.id,
          quantity: '2.000',
          reason: 'R2 retry test',
          actorUserId: ctx.buyer.globalId,
        },
      ]);
      assert.equal(compRes.attempted, 1);
      assert.equal(compRes.pending, 1);
      assert.equal(compRes.completed, 0);
      const jobId = compRes.jobIds[0];

      // Monitoring APIs expose unresolved job with strict tenant isolation
      const platMon = await api
        .get('/api/v1/platform/central-store/stock-compensations?unresolvedOnly=true')
        .set('Authorization', `Bearer ${saToken}`);
      assert.equal(platMon.status, 200);
      const foundJob = platMon.body.data.jobs.find((j) => j.id === jobId);
      assert.ok(foundJob);
      assert.equal(foundJob.status, 'PENDING');
      assert.equal(foundJob.lastErrorClass, 'CONNECTION_UNAVAILABLE');
      assert.equal(foundJob.attemptCount, 1);

      const dairyOwnMon = await api
        .get('/api/v1/dairy-store/stock-compensations?unresolvedOnly=true')
        .set('Authorization', `Bearer ${ctx.admin}`);
      assert.equal(dairyOwnMon.status, 200);
      assert.ok(dairyOwnMon.body.data.jobs.some((j) => j.id === jobId));

      const otherMon = await api
        .get('/api/v1/dairy-store/stock-compensations?unresolvedOnly=true')
        .set('Authorization', `Bearer ${otherDairy.admin}`);
      assert.equal(otherMon.status, 200);
      assert.equal(otherMon.body.data.jobs.some((j) => j.id === jobId), false);

      // Attempt 2: Timeout error classification
      injectedErr = Object.assign(new Error('Connection timeout after 5000ms'), { code: 'ETIMEDOUT' });
      const exec2 = await buyerStockCompensationService.executeCompensationJob(jobId, { ignoreBackoff: true });
      assert.equal(exec2.status, 'PENDING');
      assert.equal(exec2.errorClass, 'TIMEOUT');

      // Attempt 3: Transaction rollback error classification
      injectedErr = Object.assign(new Error('could not serialize access'), { code: '40001' });
      const exec3 = await buyerStockCompensationService.executeCompensationJob(jobId, { ignoreBackoff: true });
      assert.equal(exec3.status, 'PENDING');
      assert.equal(exec3.errorClass, 'TRANSACTION_ROLLBACK');

      // Recover tenant DB -> 3 CONCURRENT retries on the SAME job restore stock strictly ONCE!
      injectedErr = null;
      const [cr1, cr2, cr3] = await Promise.all([
        buyerStockCompensationService.executeCompensationJob(jobId, { ignoreBackoff: true }),
        buyerStockCompensationService.executeCompensationJob(jobId, { ignoreBackoff: true }),
        buyerStockCompensationService.executeCompensationJob(jobId, { ignoreBackoff: true }),
      ]);
      const executedCount = [cr1, cr2, cr3].filter((x) => x.executed).length;
      assert.equal(executedCount, 1);
      assert.ok([cr1, cr2, cr3].some((x) => x.status === 'COMPLETED'));

      const stateAfter = await getDairyState(ctx.dairy, ctx.prod.id);
      assert.equal(stateAfter.stock, '10.000');
      assert.equal(stateAfter.movements.filter((m) => m.movement_type === 'STOCK_IN').length, 1);

      // Repeated retry via API is safe no-op
      const manualRetry = await api
        .post('/api/v1/platform/central-store/stock-compensations/retry')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ ignoreBackoff: true });
      assert.equal(manualRetry.status, 200);
      assert.equal((await getDairyState(ctx.dairy, ctx.prod.id)).movements.filter((m) => m.movement_type === 'STOCK_IN').length, 1);

      // Permanent failure (missing product) stays visible and emits alerts
      const missingProdId = crypto.randomUUID();
      const permStaged = await buyerStockCompensationService.stageCompensationIntent({
        idempotencyKey: `chk-rb:perm-test:${missingProdId}`,
        compensationType: 'CHECKOUT_ROLLBACK',
        sourceType: 'DAIRY_STORE',
        organizationId: ctx.dairy.orgId,
        productId: missingProdId,
        quantity: '1.000',
        reason: 'Missing product permanent failure test',
      });
      const permExec = await buyerStockCompensationService.executeCompensationJob(permStaged.job.id, { ignoreBackoff: true });
      assert.equal(permExec.status, 'PERMANENT_FAILURE');
      assert.equal(permExec.errorClass, 'PRODUCT_NOT_FOUND');

      const permList = await buyerStockCompensationService.listCompensationJobs({
        organizationId: ctx.dairy.orgId,
        status: 'PERMANENT_FAILURE',
      });
      assert.equal(permList.summary.permanentFailure, 1);
      assert.ok(permList.jobs[0].events.some((e) => e.eventType === 'PERMANENT_FAILURE'));
    } finally {
      tenantDbManager.getStrictTenantDb = origGetStrict;
    }
  });

  it('6. R3: Optimistic locking (AND version = $4), version conflict retry, conflict exhaustion & DB unique movement constraints', async () => {
    const ctx = await setupOnlineDairy('P232R3', '416208', 6);
    const saToken = await seedPlatformAdmin();
    const centralProd = (
      await api.post('/api/v1/platform/central-store/products').set('Authorization', `Bearer ${saToken}`).send({
        name: 'P23.2 Central Unique Test',
        sku: `P232-CU-${crypto.randomBytes(2).toString('hex')}`,
        sellingPrice: 150,
        unit: 'PACK',
        openingStock: 6,
        visibilityStatus: 'VISIBLE',
      })
    ).body.data;

    // A. Simulate an external committed concurrent checkout incrementing product version (6 -> 5, v1 -> v2)
    //    right as attempt 1 tries UPDATE ... WHERE version = 1 (so attempt 1 returns 0 rows -> zero lost update!).
    //    Note: on pg-mem, rollback calls db.backup().restore(), so we persist the external committed tx
    //    on realTdb.query right after attempt 1's transaction rolls back and before attempt 2 reads.
    const origGetStrict = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);
    let simulatedBumpDone = false;
    let txAttempt = 0;
    tenantDbManager.getStrictTenantDb = async (orgId) => {
      const realTdb = await origGetStrict(orgId);
      if (orgId !== ctx.dairy.orgId) return realTdb;
      return {
        ...realTdb,
        withTransaction: async (cb) => {
          txAttempt += 1;
          const isFirst = txAttempt === 1;
          try {
            return await realTdb.withTransaction(async (client) => {
              const origClientQuery = client.query.bind(client);
              client.query = async (sql, params) => {
                if (
                  isFirst &&
                  !simulatedBumpDone &&
                  typeof sql === 'string' &&
                  sql.includes('UPDATE dairy_store_products') &&
                  sql.includes('version = $4')
                ) {
                  simulatedBumpDone = true;
                  // Verify the SQL itself enforces optimistic locking (`AND version = $4`)
                  assert.match(sql, /AND\s+version\s*=\s*\$4/i);
                  // Simulate 0 rows updated because an external concurrent checkout already bumped v1 -> v2
                  return { rows: [], rowCount: 0 };
                }
                return origClientQuery(sql, params);
              };
              return cb(client);
            });
          } finally {
            if (isFirst && simulatedBumpDone) {
              // External concurrent checkout stays committed (6 -> 5, v1 -> v2) before attempt 2 re-reads!
              await realTdb.query(
                `UPDATE dairy_store_products SET stock_quantity = 5.000, version = version + 1 WHERE id = $1 AND organization_id = $2;`,
                [ctx.prod.id, ctx.dairy.orgId]
              );
            }
          }
        },
      };
    };

    try {
      const staged = await buyerStockCompensationService.stageCompensationIntent({
        idempotencyKey: `p232-r3-ver-${ctx.prod.id}`,
        compensationType: 'CHECKOUT_ROLLBACK',
        sourceType: 'DAIRY_STORE',
        organizationId: ctx.dairy.orgId,
        productId: ctx.prod.id,
        quantity: '2.000',
        reason: 'Version conflict retry test',
      });
      const exec = await buyerStockCompensationService.executeCompensationJob(staged.job.id, {
        ignoreBackoff: true,
        maxVersionRetries: 3,
      });
      assert.equal(simulatedBumpDone, true);
      assert.equal(exec.status, 'COMPLETED');
      assert.ok(exec.versionConflicts >= 1);

      // Final stock MUST be 5 + 2 = 7 (NOT 8 — zero lost update!)
      const state = await getDairyState(ctx.dairy, ctx.prod.id);
      assert.equal(state.stock, '7.000');
      assert.equal(state.version, 3);
      assert.equal(state.movements.filter((m) => m.movement_type === 'STOCK_IN').length, 1);

      const jobDetail = await buyerStockCompensationService.listCompensationJobs({ organizationId: ctx.dairy.orgId });
      assert.ok(jobDetail.jobs[0].events.some((e) => e.eventType === 'VERSION_CONFLICT_RETRY'));
    } finally {
      tenantDbManager.getStrictTenantDb = origGetStrict;
    }

    // A2. Exhausted version conflict leaves job durably PENDING with error_class = 'VERSION_CONFLICT'
    tenantDbManager.getStrictTenantDb = async (orgId) => {
      const realTdb = await origGetStrict(orgId);
      if (orgId !== ctx.dairy.orgId) return realTdb;
      return {
        ...realTdb,
        withTransaction: async (cb) =>
          realTdb.withTransaction(async (client) => {
            const origQ = client.query.bind(client);
            client.query = async (sql, params) => {
              if (typeof sql === 'string' && sql.includes('UPDATE dairy_store_products') && sql.includes('version = $4')) {
                return { rows: [], rowCount: 0 };
              }
              return origQ(sql, params);
            };
            return cb(client);
          }),
      };
    };
    try {
      const exhaustStaged = await buyerStockCompensationService.stageCompensationIntent({
        idempotencyKey: `p232-r3-ver-exhaust-${ctx.prod.id}`,
        compensationType: 'CHECKOUT_ROLLBACK',
        sourceType: 'DAIRY_STORE',
        organizationId: ctx.dairy.orgId,
        productId: ctx.prod.id,
        quantity: '1.000',
        reason: 'Version conflict exhaustion test',
      });
      const exhaustExec = await buyerStockCompensationService.executeCompensationJob(exhaustStaged.job.id, {
        ignoreBackoff: true,
        maxVersionRetries: 2,
      });
      assert.equal(exhaustExec.status, 'PENDING');
      assert.equal(exhaustExec.errorClass, 'VERSION_CONFLICT');
      assert.equal((await getDairyState(ctx.dairy, ctx.prod.id)).stock, '7.000');
    } finally {
      tenantDbManager.getStrictTenantDb = origGetStrict;
    }

    // B. Verify DB-level UNIQUE idempotency protection on BOTH central and tenant stock movement tables
    //    (and verify multiple NULL keys remain permitted for legacy/manual rows)
    const dupKeyDairy = `dup-dairy-key-${crypto.randomUUID()}`;
    await ctx.dairy.tenantDb.query(
      `INSERT INTO dairy_store_stock_movements (organization_id, product_id, movement_type, delta_quantity, balance_before, balance_after, previous_version, new_version, reason, idempotency_key)
       VALUES ($1, $2, 'STOCK_IN', 0, 7, 7, 3, 3, 'null1', NULL),
              ($1, $2, 'STOCK_IN', 0, 7, 7, 3, 3, 'null2', NULL);`,
      [ctx.dairy.orgId, ctx.prod.id]
    );
    await ctx.dairy.tenantDb.query(
      `INSERT INTO dairy_store_stock_movements (organization_id, product_id, movement_type, delta_quantity, balance_before, balance_after, previous_version, new_version, reason, idempotency_key)
       VALUES ($1, $2, 'STOCK_IN', 0, 7, 7, 3, 3, 'first', $3);`,
      [ctx.dairy.orgId, ctx.prod.id, dupKeyDairy]
    );
    await assert.rejects(
      () =>
        ctx.dairy.tenantDb.query(
          `INSERT INTO dairy_store_stock_movements (organization_id, product_id, movement_type, delta_quantity, balance_before, balance_after, previous_version, new_version, reason, idempotency_key)
           VALUES ($1, $2, 'STOCK_IN', 0, 7, 7, 3, 3, 'dup', $3);`,
          [ctx.dairy.orgId, ctx.prod.id, dupKeyDairy]
        ),
      (err) => err?.code === '23505' || /unique|duplicate/i.test(String(err?.message))
    );

    const locId = (
      await controlDb.query(`SELECT location_id FROM central_store_products WHERE id = $1;`, [centralProd.id])
    ).rows[0].location_id;
    const dupKeyCentral = `dup-central-key-${crypto.randomUUID()}`;
    await controlDb.query(
      `INSERT INTO central_store_stock_movements (product_id, location_id, movement_type, delta_quantity, balance_before, balance_after, previous_version, new_version, reason, idempotency_key)
       VALUES ($1, $2, 'STOCK_IN', 0, 6, 6, 1, 1, 'null1', NULL),
              ($1, $2, 'STOCK_IN', 0, 6, 6, 1, 1, 'null2', NULL);`,
      [centralProd.id, locId]
    );
    await controlDb.query(
      `INSERT INTO central_store_stock_movements (product_id, location_id, movement_type, delta_quantity, balance_before, balance_after, previous_version, new_version, reason, idempotency_key)
       VALUES ($1, $2, 'STOCK_IN', 0, 6, 6, 1, 1, 'first', $3);`,
      [centralProd.id, locId, dupKeyCentral]
    );
    await assert.rejects(
      () =>
        controlDb.query(
          `INSERT INTO central_store_stock_movements (product_id, location_id, movement_type, delta_quantity, balance_before, balance_after, previous_version, new_version, reason, idempotency_key)
           VALUES ($1, $2, 'STOCK_IN', 0, 6, 6, 1, 1, 'dup', $3);`,
          [centralProd.id, locId, dupKeyCentral]
        ),
      (err) => err?.code === '23505' || /unique|duplicate/i.test(String(err?.message))
    );
  });

  it('7. R4: Concurrent cancellation restores stock once and direct release refuses COMMITTED reservations on active orders', async () => {
    await withSimulatedGateway(async (secret) => {
      const ctx = await setupOnlineDairy('P232R4', '416209', 5);
      const placed = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${ctx.buyer.token}`).send({
          idempotencyKey: 'p232-r4-cancel-1',
          addressId: ctx.addr.id,
          paymentMethod: 'COD',
          items: [{ ownershipType: 'DAIRY_STORE', productId: ctx.prod.id, quantity: 2 }],
        })
      ).body.data;
      const ordId = placed.sellerOrders[0].id;

      // Active COD order has COMMITTED reservation; direct call to releaseOrderReservationsIdempotent MUST refuse!
      const refused = await buyerOrderService.releaseOrderReservationsIdempotent(ordId, 'Unsafe direct release');
      assert.equal(refused, 0);
      assert.equal((await getDairyState(ctx.dairy, ctx.prod.id)).stock, '3.000');

      // Concurrent cancellation: [200, 409], stock restored strictly once (3 -> 5)
      const [c1, c2] = await Promise.all([
        api.post(`/api/v1/buyer/orders/${ordId}/cancel`).set('Authorization', `Bearer ${ctx.buyer.token}`).send({ reason: 'Race cancel 1' }),
        api.post(`/api/v1/buyer/orders/${ordId}/cancel`).set('Authorization', `Bearer ${ctx.buyer.token}`).send({ reason: 'Race cancel 2' }),
      ]);
      assert.deepEqual([c1.status, c2.status].sort(), [200, 409]);

      const state = await getDairyState(ctx.dairy, ctx.prod.id);
      assert.equal(state.stock, '5.000');
      assert.equal(state.movements.filter((m) => m.movement_type === 'STOCK_IN').length, 1);

      // Duplicate release request returns 0
      assert.equal(await buyerOrderService.releaseOrderReservationsIdempotent(ordId, 'Repeat release'), 0);
      assert.equal((await getDairyState(ctx.dairy, ctx.prod.id)).stock, '5.000');

      // Paid ONLINE order with COMMITTED reservation also refuses direct releaseOrderReservationsIdempotent
      const onPlaced = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${ctx.buyer.token}`).send({
          idempotencyKey: 'p232-r4-paid-1',
          addressId: ctx.addr.id,
          paymentMethod: 'ONLINE',
          items: [{ ownershipType: 'DAIRY_STORE', productId: ctx.prod.id, quantity: 1 }],
        })
      ).body.data;
      const txRef = (
        await controlDb.query(`SELECT provider_order_ref FROM buyer_payment_transactions WHERE checkout_id = $1;`, [onPlaced.checkout.id])
      ).rows[0].provider_order_ref;
      const cap = {
        eventId: 'evt-p232-r4-cap',
        eventType: 'payment.captured',
        providerOrderRef: txRef,
        providerPaymentRef: 'pay_r4_1',
        amount: 200,
        currency: 'INR',
        outcome: 'CAPTURED',
      };
      await api.post('/api/v1/webhooks/buyer-payments').set('x-dfarm-payment-signature', signWebhookBody(cap, secret)).send(cap);
      assert.equal(await buyerOrderService.releaseOrderReservationsIdempotent(onPlaced.sellerOrders[0].id, 'Should refuse paid'), 0);
      assert.equal((await getDairyState(ctx.dairy, ctx.prod.id)).stock, '4.000');
    });
  });

  it('8. R5: DFARM_STORE and DAIRY_STORE ownership parity, routing rejection & transaction rollback', async () => {
    const saToken = await seedPlatformAdmin();
    const ctx = await setupOnlineDairy('P232R5', '416210', 8);
    const centralProd = (
      await api.post('/api/v1/platform/central-store/products').set('Authorization', `Bearer ${saToken}`).send({
        name: 'P23.2 Central Parity Ghee',
        sku: `P232-CPG-${crypto.randomBytes(2).toString('hex')}`,
        sellingPrice: 500,
        unit: 'JAR',
        openingStock: 10,
        visibilityStatus: 'VISIBLE',
      })
    ).body.data;
    await api.put('/api/v1/platform/central-store/delivery-policy').set('Authorization', `Bearer ${saToken}`).send({
      deliveryEnabled: true,
      serviceablePinCodes: ['416210'],
      codEnabled: true,
      onlinePaymentEnabled: true,
    });

    // A. Direct DFARM_STORE compensation restores central stock idempotently via durable outbox
    await controlDb.query(`UPDATE central_store_products SET stock_quantity = 7.000, version = 2 WHERE id = $1;`, [centralProd.id]);
    const dfComp = await buyerOrderService.compensateRestoreStock([
      {
        attemptId: 'p232-r5-df-1',
        checkoutIdempotencyKey: 'p232-r5-chk-df',
        sourceType: 'DFARM_STORE',
        organizationId: null,
        productId: centralProd.id,
        quantity: '3.000',
        reason: 'DFARM_STORE parity restore',
        actorUserId: ctx.buyer.globalId,
      },
    ]);
    assert.equal(dfComp.completed, 1);
    assert.equal((await getCentralState(centralProd.id)).stock, '10.000');
    assert.equal((await getCentralState(centralProd.id)).movements.filter((m) => m.movement_type === 'STOCK_IN').length, 1);

    // Replaying exact same DFARM_STORE attemptId is strictly idempotent
    const dfReplay = await buyerOrderService.compensateRestoreStock([
      {
        attemptId: 'p232-r5-df-1',
        checkoutIdempotencyKey: 'p232-r5-chk-df',
        sourceType: 'DFARM_STORE',
        organizationId: null,
        productId: centralProd.id,
        quantity: '3.000',
        reason: 'DFARM_STORE parity replay',
        actorUserId: ctx.buyer.globalId,
      },
    ]);
    assert.equal(dfReplay.completed, 1);
    assert.equal((await getCentralState(centralProd.id)).stock, '10.000');
    assert.equal((await getCentralState(centralProd.id)).movements.filter((m) => m.movement_type === 'STOCK_IN').length, 1);

    // B. Ownership mismatch fails closed without cross-DB SQL
    const badCentral = await buyerOrderService.compensateRestoreStock([
      {
        attemptId: 'p232-r5-bad-c',
        checkoutIdempotencyKey: null,
        sourceType: 'DFARM_STORE',
        organizationId: ctx.dairy.orgId, // INVALID!
        productId: centralProd.id,
        quantity: '1.000',
        reason: 'Bad central org',
        actorUserId: ctx.buyer.globalId,
      },
    ]);
    assert.equal(badCentral.completed, 0);
    assert.equal(badCentral.pending, 1);

    // C. DFARM_STORE transaction rollback on expiry failure leaves reservation RESERVED, order PENDING_PAYMENT, stock deducted
    await withSimulatedGateway(async () => {
      const dfOrd = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${ctx.buyer.token}`).send({
          idempotencyKey: 'p232-r5-df-rb',
          addressId: ctx.addr.id,
          paymentMethod: 'ONLINE',
          items: [{ ownershipType: 'DFARM_STORE', productId: centralProd.id, quantity: 2 }],
        })
      ).body.data;
      const ordId = dfOrd.sellerOrders[0].id;
      await controlDb.query(
        `UPDATE buyer_inventory_reservations SET expires_at = NOW() - INTERVAL '5 minutes' WHERE seller_order_id = $1;`,
        [ordId]
      );

      const origWithTx = controlDb.withTransaction.bind(controlDb);
      let injected = false;
      controlDb.withTransaction = async (cb) =>
        origWithTx(async (client) => {
          const origQ = client.query.bind(client);
          client.query = async (sql, params) => {
            if (!injected && typeof sql === 'string' && sql.includes('INSERT INTO central_store_stock_movements') && sql.includes("'STOCK_IN'")) {
              injected = true;
              throw new Error('SIMULATED_DFARM_STORE_RESTORE_ROLLBACK');
            }
            return origQ(sql, params);
          };
          return cb(client);
        });
      try {
        await assert.rejects(
          () => buyerOrderService.releaseExpiredReservationsOnce(),
          /SIMULATED_DFARM_STORE_RESTORE_ROLLBACK/
        );
      } finally {
        controlDb.withTransaction = origWithTx;
      }
      assert.equal(injected, true);
      assert.equal((await getCentralState(centralProd.id)).stock, '8.000');
      const resv = (await controlDb.query(`SELECT status FROM buyer_inventory_reservations WHERE seller_order_id = $1;`, [ordId])).rows[0];
      assert.equal(resv.status, 'RESERVED');
      const ord = (await controlDb.query(`SELECT order_status FROM buyer_seller_orders WHERE id = $1;`, [ordId])).rows[0];
      assert.equal(ord.order_status, 'PENDING_PAYMENT');
    });

    // D. DAIRY_STORE tenant DB rollback leaves stock untouched and job PENDING
    const dJob = await buyerStockCompensationService.stageCompensationIntent({
      idempotencyKey: `p232-r5-d-rb-${ctx.prod.id}`,
      compensationType: 'CHECKOUT_ROLLBACK',
      sourceType: 'DAIRY_STORE',
      organizationId: ctx.dairy.orgId,
      productId: ctx.prod.id,
      quantity: '1.000',
      reason: 'DAIRY_STORE rollback test',
    });
    const origGetStrict = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);
    let dInjected = false;
    tenantDbManager.getStrictTenantDb = async (orgId) => {
      const realTdb = await origGetStrict(orgId);
      if (orgId !== ctx.dairy.orgId) return realTdb;
      return {
        ...realTdb,
        withTransaction: async (cb) =>
          realTdb.withTransaction(async (client) => {
            const origQ = client.query.bind(client);
            client.query = async (sql, params) => {
              if (!dInjected && typeof sql === 'string' && sql.includes('INSERT INTO dairy_store_stock_movements') && sql.includes("'STOCK_IN'")) {
                dInjected = true;
                throw Object.assign(new Error('SIMULATED_TENANT_ROLLBACK_AFTER_UPDATE'), { code: '40001' });
              }
              return origQ(sql, params);
            };
            return cb(client);
          }),
      };
    };
    try {
      const exec = await buyerStockCompensationService.executeCompensationJob(dJob.job.id, { ignoreBackoff: true });
      assert.equal(dInjected, true);
      assert.equal(exec.status, 'PENDING');
      assert.equal(exec.errorClass, 'TRANSACTION_ROLLBACK');
      assert.equal((await getDairyState(ctx.dairy, ctx.prod.id)).stock, '8.000');
      assert.equal((await getDairyState(ctx.dairy, ctx.prod.id)).movements.filter((m) => m.movement_type === 'STOCK_IN').length, 0);
    } finally {
      tenantDbManager.getStrictTenantDb = origGetStrict;
    }
  });

  it('9. Crash boundaries: interruption after intent, interruption after tenant STOCK_IN, and restart recovery via scheduler', async () => {
    const ctx = await setupOnlineDairy('P232CRASH', '416211', 10);
    const saToken = await seedPlatformAdmin();

    // Deduct 3 units in tenant DB (10 -> 7)
    await ctx.dairy.tenantDb.query(
      `UPDATE dairy_store_products SET stock_quantity = 7.000, version = 2 WHERE id = $1 AND organization_id = $2;`,
      [ctx.prod.id, ctx.dairy.orgId]
    );
    await ctx.dairy.tenantDb.query(
      `INSERT INTO dairy_store_stock_movements (organization_id, product_id, movement_type, delta_quantity, balance_before, balance_after, previous_version, new_version, reason, idempotency_key)
       VALUES ($1, $2, 'STOCK_OUT', -3.000, 10.000, 7.000, 1, 2, 'Crash test out', $3);`,
      [ctx.dairy.orgId, ctx.prod.id, `chk-out:crash:${ctx.prod.id}`]
    );

    // Boundary A: Process died right after staging PENDING intent (1 unit) before tenant DB call
    const intentKeyA = `chk-rb:crash-a:${ctx.prod.id}`;
    await buyerStockCompensationService.stageCompensationIntent({
      idempotencyKey: intentKeyA,
      compensationType: 'CHECKOUT_ROLLBACK',
      sourceType: 'DAIRY_STORE',
      organizationId: ctx.dairy.orgId,
      productId: ctx.prod.id,
      quantity: '1.000',
      reason: 'Crash boundary A',
    });

    // Boundary B: Process died AFTER tenant DB committed STOCK_IN (2 units, 7 -> 9) and BEFORE central DB marked job COMPLETED
    const intentKeyB = `chk-rb:crash-b:${ctx.prod.id}`;
    const stagedB = await buyerStockCompensationService.stageCompensationIntent({
      idempotencyKey: intentKeyB,
      compensationType: 'CHECKOUT_ROLLBACK',
      sourceType: 'DAIRY_STORE',
      organizationId: ctx.dairy.orgId,
      productId: ctx.prod.id,
      quantity: '2.000',
      reason: 'Crash boundary B',
    });
    // Simulate stale lock left by crashed worker
    await controlDb.query(
      `UPDATE buyer_stock_compensation_jobs SET status = 'RETRYING', attempt_count = 1, locked_at = NOW() - INTERVAL '120 seconds', locked_by = 'dead-worker' WHERE id = $1;`,
      [stagedB.job.id]
    );
    // Tenant movement already committed!
    const preMovRes = await ctx.dairy.tenantDb.query(
      `INSERT INTO dairy_store_stock_movements (organization_id, product_id, movement_type, delta_quantity, balance_before, balance_after, previous_version, new_version, reason, idempotency_key)
       VALUES ($1, $2, 'STOCK_IN', 2.000, 7.000, 9.000, 2, 3, 'Pre-crash restore', $3)
       RETURNING id;`,
      [ctx.dairy.orgId, ctx.prod.id, intentKeyB]
    );
    const preMovId = String(preMovRes.rows[0].id);
    await ctx.dairy.tenantDb.query(
      `UPDATE dairy_store_products SET stock_quantity = 9.000, version = 3 WHERE id = $1 AND organization_id = $2;`,
      [ctx.prod.id, ctx.dairy.orgId]
    );

    // Simulate application restart recovery via PlatformSchedulerCoordinator
    await platformSchedulerCoordinator.runBuyerStockCompensationSweepOnce({ ignoreBackoff: true });

    // Boundary A restored 9 -> 10; Boundary B reconciled ALREADY_APPLIED without double restoring!
    const state = await getDairyState(ctx.dairy, ctx.prod.id);
    assert.equal(state.stock, '10.000');
    assert.equal(state.movements.filter((m) => m.idempotency_key === intentKeyA).length, 1);
    assert.equal(state.movements.filter((m) => m.idempotency_key === intentKeyB).length, 1);

    const jobB = (
      await controlDb.query(`SELECT status, completed_movement_id FROM buyer_stock_compensation_jobs WHERE id = $1;`, [stagedB.job.id])
    ).rows[0];
    assert.equal(jobB.status, 'COMPLETED');
    assert.equal(String(jobB.completed_movement_id), preMovId);

    const evtsB = await controlDb.query(
      `SELECT event_type FROM buyer_stock_compensation_events WHERE job_id = $1;`,
      [stagedB.job.id]
    );
    assert.ok(evtsB.rows.some((e) => e.event_type === 'RECONCILED_ALREADY_APPLIED'));

    const schedStatus = await api
      .get('/api/v1/platform/central-store/scheduler/status')
      .set('Authorization', `Bearer ${saToken}`);
    assert.equal(schedStatus.status, 200);
    assert.ok(schedStatus.body.data.buyerStockCompensations.lastSuccessAt);
  });

  it('10. R6: PostgresPool.withTransaction() restores pg-mem state on throw, honors SAVEPOINTs, and serializes concurrent tx', async () => {
    const markerKey = `p232-r6-rb-${crypto.randomUUID()}`;
    const spKeyKeep = `p232-r6-sp-keep-${crypto.randomUUID()}`;
    const spKeyDrop = `p232-r6-sp-drop-${crypto.randomUUID()}`;

    // A. Throw after write -> row MUST NOT be visible afterward
    await assert.rejects(
      () =>
        controlDb.withTransaction(async (client) => {
          await client.query(
            `INSERT INTO buyer_notification_outbox (dedupe_key, recipient_type, event_type, title, message, delivery_status)
             VALUES ($1, 'PLATFORM_ADMIN', 'R6_TEST', 'Should rollback', 'Must disappear', 'IN_APP_STORED');`,
            [markerKey]
          );
          throw new Error('INTENTIONAL_R6_ROLLBACK');
        }),
      /INTENTIONAL_R6_ROLLBACK/
    );
    const afterRb = await controlDb.query(
      `SELECT id FROM buyer_notification_outbox WHERE dedupe_key = $1;`,
      [markerKey]
    );
    assert.equal(afterRb.rows.length, 0);

    // B. SAVEPOINT rollback keeps pre-savepoint write and drops post-savepoint write
    await controlDb.withTransaction(async (client) => {
      await client.query(
        `INSERT INTO buyer_notification_outbox (dedupe_key, recipient_type, event_type, title, message, delivery_status)
         VALUES ($1, 'PLATFORM_ADMIN', 'R6_SP', 'Keep', 'Pre-savepoint', 'IN_APP_STORED');`,
        [spKeyKeep]
      );
      await client.query('SAVEPOINT sp_test_1;');
      await client.query(
        `INSERT INTO buyer_notification_outbox (dedupe_key, recipient_type, event_type, title, message, delivery_status)
         VALUES ($1, 'PLATFORM_ADMIN', 'R6_SP', 'Drop', 'Post-savepoint', 'IN_APP_STORED');`,
        [spKeyDrop]
      );
      await client.query('ROLLBACK TO SAVEPOINT sp_test_1;');
      await client.query('RELEASE SAVEPOINT sp_test_1;');
    });
    assert.equal((await controlDb.query(`SELECT id FROM buyer_notification_outbox WHERE dedupe_key = $1;`, [spKeyKeep])).rows.length, 1);
    assert.equal((await controlDb.query(`SELECT id FROM buyer_notification_outbox WHERE dedupe_key = $1;`, [spKeyDrop])).rows.length, 0);

    // C. Concurrent tx rollback does NOT wipe sibling committed tx
    const keepKey = `p232-r6-conc-keep-${crypto.randomUUID()}`;
    const dropKey = `p232-r6-conc-drop-${crypto.randomUUID()}`;
    const [resA, resB] = await Promise.allSettled([
      controlDb.withTransaction(async (client) => {
        await client.query(
          `INSERT INTO buyer_notification_outbox (dedupe_key, recipient_type, event_type, title, message, delivery_status)
           VALUES ($1, 'PLATFORM_ADMIN', 'R6_CONC', 'Keep', 'Committed tx', 'IN_APP_STORED');`,
          [keepKey]
        );
      }),
      controlDb.withTransaction(async (client) => {
        await client.query(
          `INSERT INTO buyer_notification_outbox (dedupe_key, recipient_type, event_type, title, message, delivery_status)
           VALUES ($1, 'PLATFORM_ADMIN', 'R6_CONC', 'Drop', 'Rolled-back tx', 'IN_APP_STORED');`,
          [dropKey]
        );
        throw new Error('CONC_ROLLBACK_TEST');
      }),
    ]);
    assert.equal(resA.status, 'fulfilled');
    assert.equal(resB.status, 'rejected');
    assert.equal((await controlDb.query(`SELECT id FROM buyer_notification_outbox WHERE dedupe_key = $1;`, [keepKey])).rows.length, 1);
    assert.equal((await controlDb.query(`SELECT id FROM buyer_notification_outbox WHERE dedupe_key = $1;`, [dropKey])).rows.length, 0);
  });

  it('11. Exact integer milli-unit stock reconciliation across DAIRY_STORE, DFARM_STORE, reservations & compensation outbox', async () => {
    await withSimulatedGateway(async (secret) => {
      const saToken = await seedPlatformAdmin();
      const ctx = await setupOnlineDairy('P232RECON', '416212', 25);
      const centralProd = (
        await api.post('/api/v1/platform/central-store/products').set('Authorization', `Bearer ${saToken}`).send({
          name: 'P23.2 Recon Ghee',
          sku: `P232-RG-${crypto.randomBytes(2).toString('hex')}`,
          sellingPrice: 350,
          unit: 'JAR',
          openingStock: 20,
          visibilityStatus: 'VISIBLE',
        })
      ).body.data;
      await api.put('/api/v1/platform/central-store/delivery-policy').set('Authorization', `Bearer ${saToken}`).send({
        deliveryEnabled: true,
        serviceablePinCodes: ['416212'],
        codEnabled: true,
        onlinePaymentEnabled: true,
      });

      // 1. Mixed COD checkout: DAIRY 2.250 + CENTRAL 1.500 (fractional milli-units!)
      const m1 = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${ctx.buyer.token}`).send({
          idempotencyKey: 'p232-recon-1',
          addressId: ctx.addr.id,
          paymentMethod: 'COD',
          items: [
            { ownershipType: 'DAIRY_STORE', productId: ctx.prod.id, quantity: 2.25 },
            { ownershipType: 'DFARM_STORE', productId: centralProd.id, quantity: 1.5 },
          ],
        })
      ).body.data;

      // 2. ONLINE checkout captured: DAIRY 1.750 + CENTRAL 2.000
      const m2 = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${ctx.buyer.token}`).send({
          idempotencyKey: 'p232-recon-2',
          addressId: ctx.addr.id,
          paymentMethod: 'ONLINE',
          items: [
            { ownershipType: 'DAIRY_STORE', productId: ctx.prod.id, quantity: 1.75 },
            { ownershipType: 'DFARM_STORE', productId: centralProd.id, quantity: 2 },
          ],
        })
      ).body.data;
      const tx2 = (
        await controlDb.query(`SELECT provider_order_ref FROM buyer_payment_transactions WHERE checkout_id = $1;`, [m2.checkout.id])
      ).rows[0].provider_order_ref;
      const cap2 = {
        eventId: 'evt-p232-recon-cap2',
        eventType: 'payment.captured',
        providerOrderRef: tx2,
        providerPaymentRef: 'pay_recon_2',
        amount: m2.checkout.grandTotal,
        currency: 'INR',
        outcome: 'CAPTURED',
      };
      await api.post('/api/v1/webhooks/buyer-payments').set('x-dfarm-payment-signature', signWebhookBody(cap2, secret)).send(cap2);

      // 3. Cancel COD Central order (restores 1.500)
      const centralOrd1 = m1.sellerOrders.find((o) => o.sellerType === 'DFARM_STORE');
      await api.post(`/api/v1/buyer/orders/${centralOrd1.id}/cancel`).set('Authorization', `Bearer ${ctx.buyer.token}`).send({ reason: 'Recon cancel' });

      // 4. ONLINE checkout pending (stays RESERVED: DAIRY 0.500 + CENTRAL 0.500)
      await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${ctx.buyer.token}`).send({
        idempotencyKey: 'p232-recon-3',
        addressId: ctx.addr.id,
        paymentMethod: 'ONLINE',
        items: [
          { ownershipType: 'DAIRY_STORE', productId: ctx.prod.id, quantity: 0.5 },
          { ownershipType: 'DFARM_STORE', productId: centralProd.id, quantity: 0.5 },
        ],
      });

      // 5. Stage an expired ONLINE order whose DAIRY compensation fails temporarily so PENDING compensation is explicitly visible
      const m4 = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${ctx.buyer.token}`).send({
          idempotencyKey: 'p232-recon-4',
          addressId: ctx.addr.id,
          paymentMethod: 'ONLINE',
          items: [{ ownershipType: 'DAIRY_STORE', productId: ctx.prod.id, quantity: 3 }],
        })
      ).body.data;
      await controlDb.query(
        `UPDATE buyer_inventory_reservations SET expires_at = NOW() - INTERVAL '5 minutes' WHERE seller_order_id = $1;`,
        [m4.sellerOrders[0].id]
      );
      const origGetStrict = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);
      tenantDbManager.getStrictTenantDb = async (orgId) => {
        if (orgId === ctx.dairy.orgId) throw Object.assign(new Error('Tenant down during recon'), { code: 'ECONNREFUSED' });
        return origGetStrict(orgId);
      };
      try {
        await buyerOrderService.releaseExpiredReservationsOnce();
      } finally {
        tenantDbManager.getStrictTenantDb = origGetStrict;
      }

      // Compute reconciliation using exact BigInt milli-units
      const dairyState = await getDairyState(ctx.dairy, ctx.prod.id);
      const dairyLedgerNet = dairyState.movements.reduce((acc, m) => acc + toMilliUnits(m.delta_quantity), 0n);
      assert.equal(dairyLedgerNet, dairyState.stockMilli);
      // Opening 25.000 - 2.250 - 1.750 - 0.500 - 3.000 = 17.500 (with 3.000 explicitly PENDING compensation!)
      assert.equal(dairyState.stock, '17.500');

      const pendingDairyComp = (
        await controlDb.query(
          `SELECT COALESCE(SUM(quantity), 0) AS qty FROM buyer_stock_compensation_jobs WHERE organization_id = $1 AND product_id = $2 AND status IN ('PENDING', 'RETRYING');`,
          [ctx.dairy.orgId, ctx.prod.id]
        )
      ).rows[0];
      assert.equal(fromMilliUnits(toMilliUnits(pendingDairyComp.qty)), '3.000');

      // Now recover pending compensation and verify final exact balance 17.500 + 3.000 = 20.500
      await buyerStockCompensationService.reconcilePendingJobs({ organizationId: ctx.dairy.orgId, ignoreBackoff: true });
      const dairyAfter = await getDairyState(ctx.dairy, ctx.prod.id);
      const dairyLedgerAfter = dairyAfter.movements.reduce((acc, m) => acc + toMilliUnits(m.delta_quantity), 0n);
      assert.equal(dairyLedgerAfter, dairyAfter.stockMilli);
      assert.equal(dairyAfter.stock, '20.500');

      const activeDairyResv = (
        await controlDb.query(
          `SELECT COALESCE(SUM(reserved_quantity), 0) AS qty FROM buyer_inventory_reservations WHERE organization_id = $1 AND source_product_id = $2 AND status IN ('RESERVED', 'COMMITTED');`,
          [ctx.dairy.orgId, ctx.prod.id]
        )
      ).rows[0];
      // Active reservations = 2.250 + 1.750 + 0.500 = 4.500; Opening 25.000 - 4.500 = 20.500 (NO double counting!)
      assert.equal(fromMilliUnits(toMilliUnits(activeDairyResv.qty)), '4.500');
      assert.equal(toMilliUnits('25.000') - toMilliUnits(activeDairyResv.qty), dairyAfter.stockMilli);

      const centralState = await getCentralState(centralProd.id);
      const centralLedgerNet = centralState.movements.reduce((acc, m) => acc + toMilliUnits(m.delta_quantity), 0n);
      assert.equal(centralLedgerNet, centralState.stockMilli);
      // Opening 20.000 - 1.500 + 1.500 (cancelled) - 2.000 - 0.500 = 17.500
      assert.equal(centralState.stock, '17.500');

      const activeCentralResv = (
        await controlDb.query(
          `SELECT COALESCE(SUM(reserved_quantity), 0) AS qty FROM buyer_inventory_reservations WHERE source_type = 'DFARM_STORE' AND source_product_id = $1 AND status IN ('RESERVED', 'COMMITTED');`,
          [centralProd.id]
        )
      ).rows[0];
      assert.equal(fromMilliUnits(toMilliUnits(activeCentralResv.qty)), '2.500');
      assert.equal(toMilliUnits('20.000') - toMilliUnits(activeCentralResv.qty), centralState.stockMilli);

      // Zero unresolved compensation jobs remain
      const finalSummary = await buyerStockCompensationService.getSummary(ctx.dairy.orgId);
      assert.equal(finalSummary.unresolved, 0);
    });
  });
});
