import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  api,
  seedIsolatedDairyTenant,
  seedApprovedFarmer,
  tokenService,
} from './test-harness.mjs';
import { db as controlDb } from '../dist/infrastructure/database/PostgresPool.js';
import { buyerOrderService } from '../dist/application/services/BuyerOrderService.js';

async function seedPlatformAdmin() {
  const id = crypto.randomUUID();
  const phone = `+9199${Math.floor(10000000 + Math.random() * 89999999)}`;
  await controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, NULL, $2, 'P23 Super Admin', $3, $4, 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE', NOW(), NOW());`,
    [id, `p23sa-${id.slice(0, 8)}`, `p23sa-${id.slice(0, 8)}@test.local`, phone]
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
     VALUES ($1, $2, $3, 'P23 Admin', $4, $5, $5, $5, 'DAIRY_ADMIN', 'DAIRY_ADMIN', 'ACTIVE', NOW(), NOW());`,
    [id, tenant.orgId, `p23adm-${id.slice(0, 8)}`, `p23adm-${id.slice(0, 8)}@test.local`, phone]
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

async function seedBuyer(tenant, name = 'Synthetic Buyer P23') {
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

function signWebhookBody(bodyObj, secret) {
  return crypto.createHmac('sha256', secret).update(JSON.stringify(bodyObj)).digest('hex');
}

describe('Phase 23 — Buyer Checkout Integrity, Atomicity, Idempotency & Payment Consistency', () => {
  it('1. Enforces validation, server-side pricing, dairy/buyer ownership, duplicate line aggregation, concurrent idempotency, rollback safety & reconciliation', async () => {
    const dairyA = await seedIsolatedDairyTenant('P23A');
    const dairyB = await seedIsolatedDairyTenant('P23B');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id IN ($1, $2);`, [
      dairyA.orgId,
      dairyB.orgId,
    ]);

    const saToken = await seedPlatformAdmin();
    const adminA = await seedDairyAdmin(dairyA);
    const adminB = await seedDairyAdmin(dairyB);
    const buyerA = await seedBuyer(dairyA, 'Buyer A P23');
    const buyerAOther = await seedBuyer(dairyA, 'Buyer A2 P23');
    await seedApprovedFarmer(dairyA);

    const paneerA = (
      await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${adminA}`).send({
        name: 'P23 Paneer A',
        sku: 'P23-PAN-A',
        sellingPrice: 120,
        unit: 'PACK',
        openingStock: 5,
      })
    ).body.data;

    const gheeB = (
      await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${adminB}`).send({
        name: 'P23 Secret Dairy B Ghee',
        sku: 'P23-GHEE-B',
        sellingPrice: 500,
        unit: 'JAR',
        openingStock: 5,
      })
    ).body.data;

    const centralItem = (
      await api.post('/api/v1/platform/central-store/products').set('Authorization', `Bearer ${saToken}`).send({
        name: 'P23 Central Butter',
        sku: `P23-BUT-${crypto.randomBytes(2).toString('hex')}`,
        sellingPrice: 200,
        unit: 'PACK',
        openingStock: 10,
        visibilityStatus: 'VISIBLE',
      })
    ).body.data;

    const outOfStock = (
      await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${adminA}`).send({
        name: 'P23 Empty Curd',
        sku: 'P23-OOS',
        sellingPrice: 60,
        unit: 'PACK',
        openingStock: 0,
      })
    ).body.data;

    await api.put('/api/v1/dairy-store/delivery-policy').set('Authorization', `Bearer ${adminA}`).send({
      deliveryEnabled: true,
      serviceablePinCodes: ['416001'],
      codEnabled: true,
      onlinePaymentEnabled: false,
      deliveryCharge: 15,
      taxRatePercent: 0,
    });
    await api.put('/api/v1/platform/central-store/delivery-policy').set('Authorization', `Bearer ${saToken}`).send({
      deliveryEnabled: true,
      serviceablePinCodes: ['416001'],
      codEnabled: true,
      onlinePaymentEnabled: false,
      deliveryCharge: 25,
      taxRatePercent: 0,
    });

    const addrA = (
      await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyerA.token}`).send({
        label: 'HOME',
        houseBuilding: '12A',
        streetArea: 'Shahupuri',
        city: 'Kolhapur',
        pinCode: '416001',
      })
    ).body.data;

    // 1. Missing customer identity -> 401
    const unauth = await api.post('/api/v1/buyer/checkout/place').send({});
    assert.equal(unauth.status, 401);

    // 2. Empty cart validation -> 400
    const emptyRes = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        idempotencyKey: 'p23-empty-1',
        addressId: addrA.id,
        paymentMethod: 'COD',
        items: [],
      });
    assert.equal(emptyRes.status, 400);

    // 3. Invalid quantity validation -> 400
    const badQty = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        idempotencyKey: 'p23-badqty-1',
        addressId: addrA.id,
        paymentMethod: 'COD',
        items: [{ ownershipType: 'DAIRY_STORE', productId: paneerA.id, quantity: 0 }],
      });
    assert.equal(badQty.status, 400);

    // 4. Out of stock product -> 400
    const oosRes = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        idempotencyKey: 'p23-oos-1',
        addressId: addrA.id,
        paymentMethod: 'COD',
        items: [{ ownershipType: 'DAIRY_STORE', productId: outOfStock.id, quantity: 1 }],
      });
    assert.equal(oosRes.status, 400);
    assert.equal(oosRes.body?.code || oosRes.body?.error?.code, 'CHECKOUT_NOT_ELIGIBLE');

    // 5. Invalid product ID -> 400
    const badProd = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        idempotencyKey: 'p23-badprod-1',
        addressId: addrA.id,
        paymentMethod: 'COD',
        items: [{ ownershipType: 'DAIRY_STORE', productId: crypto.randomUUID(), quantity: 1 }],
      });
    assert.equal(badProd.status, 400);

    // 6. Cross-dairy product ownership rejected (Dairy B product ordered under Dairy A session)
    const crossProd = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        idempotencyKey: 'p23-crossprod-1',
        addressId: addrA.id,
        paymentMethod: 'COD',
        items: [{ ownershipType: 'DAIRY_STORE', productId: gheeB.id, quantity: 1 }],
      });
    assert.equal(crossProd.status, 400);

    // 7. Cross-dairy header mismatch & forged owner fields -> 403
    const crossHdr = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .set('X-Dairy-Id', dairyB.orgId)
      .send({
        idempotencyKey: 'p23-crosshdr-1',
        addressId: addrA.id,
        paymentMethod: 'COD',
        items: [{ ownershipType: 'DAIRY_STORE', productId: paneerA.id, quantity: 1 }],
      });
    assert.equal(crossHdr.status, 403);

    const forgedOwner = await api
      .post('/api/v1/buyer/checkout/quote')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        addressId: addrA.id,
        buyerMembershipId: buyerAOther.memId,
        items: [{ ownershipType: 'DAIRY_STORE', productId: paneerA.id, quantity: 1 }],
      });
    assert.equal(forgedOwner.status, 403);

    // 8. Duplicate product lines aggregated before stock validation (3 + 3 = 6 > stock 5)
    const dupLineOversell = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        idempotencyKey: 'p23-dupline-oversell-1',
        addressId: addrA.id,
        paymentMethod: 'COD',
        items: [
          { ownershipType: 'DAIRY_STORE', productId: paneerA.id, quantity: 3 },
          { ownershipType: 'DAIRY_STORE', productId: paneerA.id, quantity: 3 },
        ],
      });
    assert.equal(dupLineOversell.status, 400);

    // 9. Price changed check (client sends stale expectedUnitPrice 99 vs authoritative 120)
    const priceDrift = await api
      .post('/api/v1/buyer/checkout/place')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({
        idempotencyKey: 'p23-drift-1',
        addressId: addrA.id,
        paymentMethod: 'COD',
        items: [{ ownershipType: 'DAIRY_STORE', productId: paneerA.id, quantity: 1, expectedUnitPrice: 99 }],
      });
    assert.equal(priceDrift.status, 409);
    assert.equal(priceDrift.body?.code || priceDrift.body?.error?.code, 'PRICE_CHANGED_RECONFIRM_REQUIRED');

    // 10. Server ignores client-supplied fake totals & prices when confirmed, marks COD_PENDING (never PAID)
    const concurrentKey = 'p23-concurrent-dup-001';
    const payload = {
      idempotencyKey: concurrentKey,
      addressId: addrA.id,
      paymentMethod: 'COD',
      confirmPriceChanges: true,
      grandTotal: 1, // spoofed total must be ignored by server
      items: [
        { ownershipType: 'DAIRY_STORE', productId: paneerA.id, quantity: 2, expectedUnitPrice: 120 },
        { ownershipType: 'DFARM_STORE', productId: centralItem.id, quantity: 1, expectedUnitPrice: 200 },
      ],
    };

    const [c1, c2] = await Promise.all([
      api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyerA.token}`).send(payload),
      api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyerA.token}`).send(payload),
    ]);
    assert.ok([200, 201].includes(c1.status), `Expected 200/201 got ${c1.status}: ${JSON.stringify(c1.body)}`);
    assert.ok([200, 201].includes(c2.status), `Expected 200/201 got ${c2.status}: ${JSON.stringify(c2.body)}`);
    assert.equal(c1.body.data.checkout.id, c2.body.data.checkout.id);
    assert.equal(c1.body.data.checkout.grandTotal, 480); // (240 + 15) + (200 + 25) = 480
    assert.equal(c1.body.data.checkout.paymentStatus, 'COD_PENDING');
    assert.equal(c1.body.data.checkout.checkoutStatus, 'PLACED');
    assert.ok([c1.body.data.isDuplicate, c2.body.data.isDuplicate].includes(false));
    assert.ok([c1.body.data.isDuplicate, c2.body.data.isDuplicate].includes(true));

    // Stock deducted exactly ONCE (5 -> 3 for paneerA, 10 -> 9 for centralItem)
    const paneerAfter = (await api.get(`/api/v1/dairy-store/products/${paneerA.id}`).set('Authorization', `Bearer ${adminA}`)).body.data;
    assert.equal(paneerAfter.stockQuantity, 3);
    const centralAfter = (await api.get('/api/v1/platform/central-store/products').set('Authorization', `Bearer ${saToken}`)).body.data.products.find((p) => p.id === centralItem.id);
    assert.equal(centralAfter.stockQuantity, 9);

    // 11. Exact idempotency reconciliation endpoint works for owner, hides from other buyers, returns null for unknown
    const reconOwner = await api
      .get(`/api/v1/buyer/checkouts/by-idempotency/${encodeURIComponent(concurrentKey)}`)
      .set('Authorization', `Bearer ${buyerA.token}`);
    assert.equal(reconOwner.status, 200);
    assert.equal(reconOwner.body.data.checkout.id, c1.body.data.checkout.id);

    const reconOther = await api
      .get(`/api/v1/buyer/checkouts/by-idempotency/${encodeURIComponent(concurrentKey)}`)
      .set('Authorization', `Bearer ${buyerAOther.token}`);
    assert.equal(reconOther.status, 200);
    assert.equal(reconOther.body.data, null);

    const reconMissing = await api
      .get('/api/v1/buyer/checkouts/by-idempotency/non-existent-p23-key')
      .set('Authorization', `Bearer ${buyerA.token}`);
    assert.equal(reconMissing.status, 200);
    assert.equal(reconMissing.body.data, null);

    // 12. Order history shows persisted checkout & order details match
    const history = await api.get('/api/v1/buyer/checkouts').set('Authorization', `Bearer ${buyerA.token}`);
    assert.equal(history.status, 200);
    assert.equal(history.body.data.length, 1);
    assert.equal(history.body.data[0].checkout.checkoutRef, c1.body.data.checkout.checkoutRef);
    assert.equal(history.body.data[0].sellerOrders.length, 2);

    // 13. Simulated control-plane failure leaves NO orphan checkout and restores DAIRY_STORE stock + STOCK_IN movement
    const failKey = 'p23-tx-rollback-test-1';
    const origWithTx = controlDb.withTransaction.bind(controlDb);
    controlDb.withTransaction = async () => {
      throw new Error('SIMULATED_DB_FAILURE_MID_CHECKOUT');
    };
    try {
      await assert.rejects(
        () =>
          buyerOrderService.placeCheckout(
            {
              globalCustomerId: buyerA.globalId,
              buyerMembershipId: buyerA.memId,
              organizationId: dairyA.orgId,
            },
            {
              idempotencyKey: failKey,
              addressId: addrA.id,
              paymentMethod: 'COD',
              items: [{ ownershipType: 'DAIRY_STORE', productId: paneerA.id, quantity: 1 }],
            }
          ),
        /SIMULATED_DB_FAILURE_MID_CHECKOUT/
      );
    } finally {
      controlDb.withTransaction = origWithTx;
    }

    const orphanCheck = await controlDb.query(
      `SELECT id FROM buyer_checkouts WHERE buyer_membership_id = $1 AND idempotency_key = $2;`,
      [buyerA.memId, failKey]
    );
    assert.equal(orphanCheck.rows.length, 0);

    const paneerRestored = (await api.get(`/api/v1/dairy-store/products/${paneerA.id}`).set('Authorization', `Bearer ${adminA}`)).body.data;
    assert.equal(paneerRestored.stockQuantity, 3); // compensated cleanly back to 3

    const movRes = await dairyA.tenantDb.query(
      `SELECT movement_type, delta_quantity FROM dairy_store_stock_movements WHERE organization_id = $1 AND product_id = $2 ORDER BY created_at DESC LIMIT 2;`,
      [dairyA.orgId, paneerA.id]
    );
    assert.ok(movRes.rows.some((r) => r.movement_type === 'STOCK_IN' && Number(r.delta_quantity) === 1));
  });

  it('2. Keeps ONLINE payment statuses, seller order paymentStatus, and inventory reservations consistent across pending, failed, captured, and late webhooks', async () => {
    const dairy = await seedIsolatedDairyTenant('P23PAY');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id = $1;`, [dairy.orgId]);
    const admin = await seedDairyAdmin(dairy);
    const buyer = await seedBuyer(dairy, 'Online Buyer P23');

    const prevProv = process.env.BUYER_PAYMENT_PROVIDER;
    const prevSec = process.env.BUYER_PAYMENT_WEBHOOK_SECRET;
    process.env.BUYER_PAYMENT_PROVIDER = 'TEST_GW';
    process.env.BUYER_PAYMENT_WEBHOOK_SECRET = 'p23-webhook-secret-9876543210';

    try {
      const prod = (
        await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${admin}`).send({
          name: 'P23 Ghee Online',
          sku: 'P23-GHEE-ON',
          sellingPrice: 300,
          unit: 'JAR',
          openingStock: 4,
        })
      ).body.data;

      await api.put('/api/v1/dairy-store/delivery-policy').set('Authorization', `Bearer ${admin}`).send({
        deliveryEnabled: true,
        serviceablePinCodes: ['416002'],
        codEnabled: false,
        onlinePaymentEnabled: true,
      });

      const addr = (
        await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyer.token}`).send({
          label: 'HOME',
          houseBuilding: '7B',
          streetArea: 'Rajarampuri',
          city: 'Kolhapur',
          pinCode: '416002',
        })
      ).body.data;

      // A. Failed online payment updates checkout, tx, allocation, AND seller_order to FAILED
      const failChk = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyer.token}`).send({
          idempotencyKey: 'p23-online-fail-1',
          addressId: addr.id,
          paymentMethod: 'ONLINE',
          items: [{ ownershipType: 'DAIRY_STORE', productId: prod.id, quantity: 1 }],
        })
      ).body.data;
      assert.equal(failChk.checkout.checkoutStatus, 'PENDING_PAYMENT');
      assert.equal(failChk.checkout.paymentStatus, 'PENDING');
      assert.equal(failChk.sellerOrders[0].orderStatus, 'PENDING_PAYMENT');
      assert.equal(failChk.sellerOrders[0].paymentStatus, 'PENDING');

      const failTx = (await controlDb.query(`SELECT provider_order_ref FROM buyer_payment_transactions WHERE checkout_id = $1;`, [failChk.checkout.id])).rows[0];
      const failBody = {
        eventId: 'evt-p23-fail-1',
        eventType: 'payment.failed',
        providerOrderRef: failTx.provider_order_ref,
        amount: 300,
        currency: 'INR',
        outcome: 'FAILED',
      };
      const failWh = await api
        .post('/api/v1/webhooks/buyer-payments')
        .set('x-dfarm-payment-signature', signWebhookBody(failBody, process.env.BUYER_PAYMENT_WEBHOOK_SECRET))
        .send(failBody);
      assert.equal(failWh.status, 200);

      const failDetail = (
        await api.get(`/api/v1/buyer/checkouts/${failChk.checkout.id}`).set('Authorization', `Bearer ${buyer.token}`)
      ).body.data;
      assert.equal(failDetail.checkout.checkoutStatus, 'PAYMENT_FAILED');
      assert.equal(failDetail.checkout.paymentStatus, 'FAILED');
      assert.equal(failDetail.sellerOrders[0].paymentStatus, 'FAILED');

      const failAlloc = await controlDb.query(
        `SELECT allocation_status FROM buyer_payment_allocations WHERE seller_order_id = $1;`,
        [failChk.sellerOrders[0].id]
      );
      assert.equal(failAlloc.rows[0].allocation_status, 'FAILED');

      // B. Captured online payment commits inventory reservation so expiry scheduler CANNOT release paid stock
      const paidChk = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyer.token}`).send({
          idempotencyKey: 'p23-online-paid-1',
          addressId: addr.id,
          paymentMethod: 'ONLINE',
          items: [{ ownershipType: 'DAIRY_STORE', productId: prod.id, quantity: 1 }],
        })
      ).body.data;
      const paidTx = (await controlDb.query(`SELECT provider_order_ref FROM buyer_payment_transactions WHERE checkout_id = $1;`, [paidChk.checkout.id])).rows[0];
      const paidBody = {
        eventId: 'evt-p23-paid-1',
        eventType: 'payment.captured',
        providerOrderRef: paidTx.provider_order_ref,
        providerPaymentRef: 'pay_p23_001',
        amount: 300,
        currency: 'INR',
        outcome: 'CAPTURED',
      };
      const paidWh = await api
        .post('/api/v1/webhooks/buyer-payments')
        .set('x-dfarm-payment-signature', signWebhookBody(paidBody, process.env.BUYER_PAYMENT_WEBHOOK_SECRET))
        .send(paidBody);
      assert.equal(paidWh.status, 200);
      assert.equal(paidWh.body.data.status, 'CAPTURED');

      const resvRow = await controlDb.query(
        `SELECT status, expires_at, committed_at FROM buyer_inventory_reservations WHERE seller_order_id = $1;`,
        [paidChk.sellerOrders[0].id]
      );
      assert.equal(resvRow.rows[0].status, 'COMMITTED');
      assert.equal(resvRow.rows[0].expires_at, null);
      assert.ok(resvRow.rows[0].committed_at);

      // Delayed FAILED webhook after CAPTURED must NOT regress PAID order
      const lateFailBody = {
        eventId: 'evt-p23-late-fail-1',
        eventType: 'payment.failed',
        providerOrderRef: paidTx.provider_order_ref,
        amount: 300,
        currency: 'INR',
        outcome: 'FAILED',
      };
      const lateFailWh = await api
        .post('/api/v1/webhooks/buyer-payments')
        .set('x-dfarm-payment-signature', signWebhookBody(lateFailBody, process.env.BUYER_PAYMENT_WEBHOOK_SECRET))
        .send(lateFailBody);
      assert.equal(lateFailWh.status, 200);
      assert.equal(lateFailWh.body.data.status, 'IGNORED_AFTER_PAID');

      const paidDetail = (
        await api.get(`/api/v1/buyer/checkouts/${paidChk.checkout.id}`).set('Authorization', `Bearer ${buyer.token}`)
      ).body.data;
      assert.equal(paidDetail.checkout.paymentStatus, 'PAID');
      assert.equal(paidDetail.checkout.checkoutStatus, 'PLACED');
      assert.equal(paidDetail.sellerOrders[0].orderStatus, 'PLACED');
      assert.equal(paidDetail.sellerOrders[0].paymentStatus, 'PAID');
    } finally {
      if (prevProv === undefined) delete process.env.BUYER_PAYMENT_PROVIDER;
      else process.env.BUYER_PAYMENT_PROVIDER = prevProv;
      if (prevSec === undefined) delete process.env.BUYER_PAYMENT_WEBHOOK_SECRET;
      else process.env.BUYER_PAYMENT_WEBHOOK_SECRET = prevSec;
    }
  });
});
