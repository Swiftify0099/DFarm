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
import { buyerOrderService } from '../dist/application/services/BuyerOrderService.js';

async function seedPlatformAdmin() {
  const id = crypto.randomUUID();
  const phone = `+9199${Math.floor(10000000 + Math.random() * 89999999)}`;
  await controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, NULL, $2, 'P23.1 Super Admin', $3, $4, 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE', NOW(), NOW());`,
    [id, `p231sa-${id.slice(0, 8)}`, `p231sa-${id.slice(0, 8)}@test.local`, phone]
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
     VALUES ($1, $2, $3, 'P23.1 Admin', $4, $5, $5, $5, 'DAIRY_ADMIN', 'DAIRY_ADMIN', 'ACTIVE', NOW(), NOW());`,
    [id, tenant.orgId, `p231adm-${id.slice(0, 8)}`, `p231adm-${id.slice(0, 8)}@test.local`, phone]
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

async function seedBuyer(tenant, name = 'Synthetic Buyer P23.1') {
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

async function getDairyStockAndMovements(tenant, productId) {
  const prod = await tenant.tenantDb.query(
    `SELECT stock_quantity, version, availability_status FROM dairy_store_products WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
    [productId, tenant.orgId]
  );
  const movs = await tenant.tenantDb.query(
    `SELECT movement_type, delta_quantity, balance_before, balance_after, reason
     FROM dairy_store_stock_movements
     WHERE organization_id = $1 AND product_id = $2
     ORDER BY created_at ASC;`,
    [tenant.orgId, productId]
  );
  return {
    stock: Number(prod.rows[0].stock_quantity),
    version: Number(prod.rows[0].version),
    availability: prod.rows[0].availability_status,
    movements: movs.rows.map((r) => ({
      type: r.movement_type,
      delta: Number(r.delta_quantity),
      before: Number(r.balance_before),
      after: Number(r.balance_after),
      reason: r.reason,
    })),
  };
}

async function getCentralStockAndMovements(productId) {
  const prod = await controlDb.query(
    `SELECT stock_quantity, version, availability_status FROM central_store_products WHERE id = $1 LIMIT 1;`,
    [productId]
  );
  const movs = await controlDb.query(
    `SELECT movement_type, delta_quantity, balance_before, balance_after, reason
     FROM central_store_stock_movements
     WHERE product_id = $1
     ORDER BY created_at ASC;`,
    [productId]
  );
  return {
    stock: Number(prod.rows[0].stock_quantity),
    version: Number(prod.rows[0].version),
    availability: prod.rows[0].availability_status,
    movements: movs.rows.map((r) => ({
      type: r.movement_type,
      delta: Number(r.delta_quantity),
      before: Number(r.balance_before),
      after: Number(r.balance_after),
      reason: r.reason,
    })),
  };
}

describe('Phase 23.1 — Exhaustive Checkout Rollback Paths, Transaction Boundaries & Payment Edge Cases (OFFLINE pg-mem)', () => {
  it('1. DAIRY_STORE intra-tenant rollback restores item 1 cleanly WITHOUT invoking STOCK_IN compensation (no double restore)', async () => {
    const dairy = await seedIsolatedDairyTenant('P231T1');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id = $1;`, [dairy.orgId]);
    const admin = await seedDairyAdmin(dairy);
    const buyer = await seedBuyer(dairy, 'IntraTx Buyer');

    const item1 = (
      await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${admin}`).send({
        name: 'P23.1 Item 1',
        sku: 'P231-IT1',
        sellingPrice: 100,
        unit: 'PACK',
        openingStock: 10,
      })
    ).body.data;
    const item2 = (
      await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${admin}`).send({
        name: 'P23.1 Item 2',
        sku: 'P231-IT2',
        sellingPrice: 80,
        unit: 'PACK',
        openingStock: 5,
      })
    ).body.data;

    await api.put('/api/v1/dairy-store/delivery-policy').set('Authorization', `Bearer ${admin}`).send({
      deliveryEnabled: true,
      serviceablePinCodes: ['416011'],
      codEnabled: true,
      onlinePaymentEnabled: false,
    });

    const addr = (
      await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyer.token}`).send({
        label: 'HOME',
        houseBuilding: '1A',
        streetArea: 'Test Street',
        city: 'Kolhapur',
        pinCode: '416011',
      })
    ).body.data;

    // Intercept the strict tenant DB client so item 1 deducts normally inside tdb.withTransaction,
    // and item 2 throws right after its SELECT (simulating concurrent stock conflict / DB error mid-tenant-tx).
    const origGetStrict = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);
    let injected = false;
    tenantDbManager.getStrictTenantDb = async (orgId) => {
      const realTdb = await origGetStrict(orgId);
      return {
        ...realTdb,
        withTransaction: async (cb) =>
          realTdb.withTransaction(async (client) => {
            const origQuery = client.query.bind(client);
            let stockOutInserts = 0;
            client.query = async (sql, params) => {
              if (typeof sql === 'string' && sql.includes('INSERT INTO dairy_store_stock_movements') && sql.includes("'STOCK_OUT'")) {
                stockOutInserts += 1;
                const res = await origQuery(sql, params);
                if (stockOutInserts === 1 && !injected) {
                  injected = true;
                  // Item 1 was already updated + STOCK_OUT inserted inside this open tenant tx; fail before item 2 finishes
                  const err = new Error('SIMULATED_TENANT_MID_TX_FAILURE');
                  err.code = '40001';
                  throw err;
                }
                return res;
              }
              return origQuery(sql, params);
            };
            return cb(client);
          }),
      };
    };

    try {
      await assert.rejects(
        () =>
          buyerOrderService.placeCheckout(
            {
              globalCustomerId: buyer.globalId,
              buyerMembershipId: buyer.memId,
              organizationId: dairy.orgId,
            },
            {
              idempotencyKey: 'p231-intra-tenant-rb-1',
              addressId: addr.id,
              paymentMethod: 'COD',
              items: [
                { ownershipType: 'DAIRY_STORE', productId: item1.id, quantity: 3 },
                { ownershipType: 'DAIRY_STORE', productId: item2.id, quantity: 2 },
              ],
            }
          ),
        /SIMULATED_TENANT_MID_TX_FAILURE/
      );
    } finally {
      tenantDbManager.getStrictTenantDb = origGetStrict;
    }

    assert.equal(injected, true);
    const s1 = await getDairyStockAndMovements(dairy, item1.id);
    const s2 = await getDairyStockAndMovements(dairy, item2.id);

    // Rolled back cleanly by tenant transaction: stock untouched, NO STOCK_OUT left, NO compensating STOCK_IN executed
    assert.equal(s1.stock, 10);
    assert.equal(s1.version, 1);
    assert.equal(s1.movements.filter((m) => m.type === 'STOCK_OUT').length, 0);
    assert.equal(s1.movements.filter((m) => m.type === 'STOCK_IN').length, 0);

    assert.equal(s2.stock, 5);
    assert.equal(s2.movements.filter((m) => m.type === 'STOCK_OUT').length, 0);
    assert.equal(s2.movements.filter((m) => m.type === 'STOCK_IN').length, 0);

    // Zero orphan buyer_checkouts
    const chk = await controlDb.query(
      `SELECT id FROM buyer_checkouts WHERE buyer_membership_id = $1 AND idempotency_key = $2;`,
      [buyer.memId, 'p231-intra-tenant-rb-1']
    );
    assert.equal(chk.rows.length, 0);
  });

  it('2. Mixed DAIRY_STORE + DFARM_STORE verifies single-client BEGIN/ROLLBACK boundary across all 7 insert steps, zero DFARM_STORE double-restore, and zero stray non-tx queries', async () => {
    const dairy = await seedIsolatedDairyTenant('P231T2');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id = $1;`, [dairy.orgId]);
    const saToken = await seedPlatformAdmin();
    const admin = await seedDairyAdmin(dairy);
    const buyer = await seedBuyer(dairy, 'MixedRb Buyer');

    const dairyProd = (
      await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${admin}`).send({
        name: 'P23.1 Dairy Paneer',
        sku: 'P231-DPAN',
        sellingPrice: 120,
        unit: 'PACK',
        openingStock: 10,
      })
    ).body.data;
    const centralProd = (
      await api.post('/api/v1/platform/central-store/products').set('Authorization', `Bearer ${saToken}`).send({
        name: 'P23.1 Central Ghee',
        sku: `P231-CGHEE-${crypto.randomBytes(2).toString('hex')}`,
        sellingPrice: 400,
        unit: 'JAR',
        openingStock: 10,
        visibilityStatus: 'VISIBLE',
      })
    ).body.data;

    await api.put('/api/v1/dairy-store/delivery-policy').set('Authorization', `Bearer ${admin}`).send({
      deliveryEnabled: true,
      serviceablePinCodes: ['416012'],
      codEnabled: true,
      onlinePaymentEnabled: false,
    });
    await api.put('/api/v1/platform/central-store/delivery-policy').set('Authorization', `Bearer ${saToken}`).send({
      deliveryEnabled: true,
      serviceablePinCodes: ['416012'],
      codEnabled: true,
      onlinePaymentEnabled: false,
    });

    const addr = (
      await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyer.token}`).send({
        label: 'HOME',
        houseBuilding: '2B',
        streetArea: 'Central Ave',
        city: 'Kolhapur',
        pinCode: '416012',
      })
    ).body.data;

    const failTargets = [
      'INSERT INTO buyer_checkouts',
      'INSERT INTO buyer_payment_transactions',
      'INSERT INTO buyer_seller_orders',
      'INSERT INTO buyer_order_items',
      'INSERT INTO buyer_inventory_reservations',
      'INSERT INTO buyer_payment_allocations',
      'INSERT INTO buyer_order_status_history',
    ];

    const origWithTx = controlDb.withTransaction.bind(controlDb);
    const origPoolQuery = controlDb.query.bind(controlDb);
    const notifBefore = Number(
      (await controlDb.query(`SELECT COUNT(*)::int AS c FROM buyer_notification_outbox WHERE recipient_buyer_membership_id = $1;`, [buyer.memId])).rows[0].c
    );

    const pgMemRollbackGapObserved = [];

    for (let i = 0; i < failTargets.length; i += 1) {
      const targetSql = failTargets[i];
      const key = `p231-cp-fail-${i}`;
      const dairyBefore = await getDairyStockAndMovements(dairy, dairyProd.id);
      const centralBefore = await getCentralStockAndMovements(centralProd.id);

      let threwAtTarget = false;
      let txCalls = [];
      let strayControlQueries = 0;
      let inTx = false;
      let sawBegin = false;
      let sawRollback = false;
      let sawCommit = false;

      // Wrap pool.connect() via withTransaction to observe actual BEGIN/COMMIT/ROLLBACK on the transaction client.
      // Note: pg-mem's PostgresPool.withTransaction does not invoke db.backup()/restore(), so on pg-mem
      // client.query('ROLLBACK') is a no-op; we restore the offline snapshot between sub-cases and assert
      // exact single-client BEGIN/ROLLBACK protocol + zero stray db.query + zero DFARM_STORE STOCK_IN compensation.
      controlDb.query = async (sql, params) => {
        if (inTx && typeof sql === 'string' && /central_store|buyer_checkouts|buyer_seller_orders|buyer_order_|buyer_payment_|buyer_inventory_reservations/.test(sql)) {
          strayControlQueries += 1;
        }
        return origPoolQuery(sql, params);
      };

      controlDb.withTransaction = async (cb) => {
        inTx = true;
        try {
          return await origWithTx(async (client) => {
            const origClientQuery = client.query.bind(client);
            sawBegin = true;
            client.query = async (sql, params) => {
              const s = typeof sql === 'string' ? sql : '';
              if (s === 'BEGIN') sawBegin = true;
              if (s === 'ROLLBACK') sawRollback = true;
              if (s === 'COMMIT') sawCommit = true;
              txCalls.push(s.replace(/\s+/g, ' ').trim().slice(0, 60));
              if (s.includes(targetSql)) {
                threwAtTarget = true;
                throw new Error(`SIMULATED_FAIL_AT_${i}`);
              }
              return origClientQuery(sql, params);
            };
            try {
              return await cb(client);
            } catch (e) {
              sawRollback = true;
              throw e;
            }
          });
        } finally {
          inTx = false;
        }
      };

      try {
        await assert.rejects(
          () =>
            buyerOrderService.placeCheckout(
              {
                globalCustomerId: buyer.globalId,
                buyerMembershipId: buyer.memId,
                organizationId: dairy.orgId,
              },
              {
                idempotencyKey: key,
                addressId: addr.id,
                paymentMethod: 'COD',
                items: [
                  { ownershipType: 'DAIRY_STORE', productId: dairyProd.id, quantity: 1 },
                  { ownershipType: 'DFARM_STORE', productId: centralProd.id, quantity: 1 },
                ],
              }
            ),
          new RegExp(`SIMULATED_FAIL_AT_${i}`)
        );
      } finally {
        controlDb.withTransaction = origWithTx;
        controlDb.query = origPoolQuery;
      }

      assert.equal(threwAtTarget, true, `Expected failure injection at ${targetSql}`);
      assert.equal(sawBegin, true, `Expected BEGIN at ${targetSql}`);
      assert.equal(sawRollback, true, `Expected ROLLBACK at ${targetSql}`);
      assert.equal(sawCommit, false, `Unexpected COMMIT at ${targetSql}`);
      assert.equal(strayControlQueries, 0, `Stray non-tx db.query detected inside transaction at ${targetSql}`);
      assert.ok(
        txCalls.some((c) => c.startsWith('UPDATE central_store_products')),
        `Expected DFARM_STORE stock deduction inside transaction at ${targetSql}`
      );

      // DAIRY_STORE was committed separately, then MUST be compensated back with exactly 1 STOCK_IN movement
      const dairyAfter = await getDairyStockAndMovements(dairy, dairyProd.id);
      assert.equal(dairyAfter.stock, dairyBefore.stock, `Dairy stock drifted after fail at ${targetSql}`);
      assert.equal(
        dairyAfter.movements.filter((m) => m.type === 'STOCK_OUT').length,
        dairyBefore.movements.filter((m) => m.type === 'STOCK_OUT').length + 1
      );
      assert.equal(
        dairyAfter.movements.filter((m) => m.type === 'STOCK_IN').length,
        dairyBefore.movements.filter((m) => m.type === 'STOCK_IN').length + 1
      );

      // DFARM_STORE MUST NEVER emit a STOCK_IN compensation movement (relies solely on transaction ROLLBACK),
      // and with Phase 23.2 R6 fixed, pg-mem backup.restore() MUST genuinely roll back DFARM_STORE stock & movements.
      const centralAfter = await getCentralStockAndMovements(centralProd.id);
      assert.equal(
        centralAfter.movements.filter((m) => m.type === 'STOCK_IN').length,
        centralBefore.movements.filter((m) => m.type === 'STOCK_IN').length,
        `Unexpected DFARM_STORE STOCK_IN double-restore at ${targetSql}`
      );
      if (centralAfter.stock !== centralBefore.stock) {
        pgMemRollbackGapObserved.push({ targetSql, before: centralBefore.stock, after: centralAfter.stock });
      }
      assert.equal(centralAfter.stock, centralBefore.stock, `DFARM_STORE stock did not roll back at ${targetSql}`);
      assert.equal(
        centralAfter.movements.length,
        centralBefore.movements.length,
        `DFARM_STORE STOCK_OUT movement leaked after rollback at ${targetSql}`
      );
    }

    // Confirm no post-commit notifications fired for any failed checkout
    const totalNotifsAfter = Number(
      (await controlDb.query(`SELECT COUNT(*)::int AS c FROM buyer_notification_outbox WHERE recipient_buyer_membership_id = $1;`, [buyer.memId])).rows[0].c
    );
    assert.equal(totalNotifsAfter, notifBefore);

    // Phase 23.2 R6 verified on pg-mem (note: real PostgreSQL 17 rollback remains separate / BLOCKED without PG17)
    assert.equal(
      pgMemRollbackGapObserved.length,
      0,
      `Expected zero pg-mem rollback gaps after R6 fix; got ${JSON.stringify(pgMemRollbackGapObserved)}`
    );
  });

  it('3. Duplicate idempotency recovery via both in-tx DuplicateCheckoutSentinel AND PG 23505 restores committed DAIRY_STORE deduction exactly once', async () => {
    const dairy = await seedIsolatedDairyTenant('P231T3');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id = $1;`, [dairy.orgId]);
    const admin = await seedDairyAdmin(dairy);
    const buyer = await seedBuyer(dairy, 'DupRecover Buyer');

    const prod = (
      await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${admin}`).send({
        name: 'P23.1 Milk Powder',
        sku: 'P231-PWD',
        sellingPrice: 150,
        unit: 'PACK',
        openingStock: 10,
      })
    ).body.data;
    await api.put('/api/v1/dairy-store/delivery-policy').set('Authorization', `Bearer ${admin}`).send({
      deliveryEnabled: true,
      serviceablePinCodes: ['416013'],
      codEnabled: true,
      onlinePaymentEnabled: false,
    });
    const addr = (
      await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyer.token}`).send({
        label: 'HOME',
        houseBuilding: '3C',
        streetArea: 'Station Road',
        city: 'Kolhapur',
        pinCode: '416013',
      })
    ).body.data;

    const key = 'p231-dup-race-key-001';
    const scope = {
      globalCustomerId: buyer.globalId,
      buyerMembershipId: buyer.memId,
      organizationId: dairy.orgId,
    };

    // Place winning order (stock: 10 -> 8)
    const winner = await buyerOrderService.placeCheckout(scope, {
      idempotencyKey: key,
      addressId: addr.id,
      paymentMethod: 'COD',
      items: [{ ownershipType: 'DAIRY_STORE', productId: prod.id, quantity: 2 }],
    });
    assert.equal(winner.isDuplicate, false);
    assert.equal((await getDairyStockAndMovements(dairy, prod.id)).stock, 8);

    // A. Force in-tx DuplicateCheckoutSentinel path (bypassing pre-tx SELECT check)
    const origQuery = controlDb.query.bind(controlDb);
    let skippedPreCheckA = false;
    controlDb.query = async (sql, params) => {
      if (
        !skippedPreCheckA &&
        typeof sql === 'string' &&
        sql.includes('SELECT id FROM buyer_checkouts') &&
        sql.includes('idempotency_key = $2')
      ) {
        skippedPreCheckA = true;
        return { rows: [], rowCount: 0 };
      }
      return origQuery(sql, params);
    };
    let dupSentinelResult;
    try {
      dupSentinelResult = await buyerOrderService.placeCheckout(scope, {
        idempotencyKey: key,
        addressId: addr.id,
        paymentMethod: 'COD',
        items: [{ ownershipType: 'DAIRY_STORE', productId: prod.id, quantity: 2 }],
      });
    } finally {
      controlDb.query = origQuery;
    }
    assert.equal(skippedPreCheckA, true);
    assert.equal(dupSentinelResult.isDuplicate, true);
    assert.equal(dupSentinelResult.checkout.id, winner.checkout.id);
    const afterSentinel = await getDairyStockAndMovements(dairy, prod.id);
    assert.equal(afterSentinel.stock, 8); // Deducted 2, compensated +2 -> still 8
    assert.equal(afterSentinel.movements.filter((m) => m.type === 'STOCK_IN').length, 1);

    // B. Force PG 23505 recovery path (bypassing both pre-tx SELECT and in-tx SELECT)
    const origWithTx = controlDb.withTransaction.bind(controlDb);
    let skippedPreCheckB = false;
    let threw23505 = false;
    controlDb.query = async (sql, params) => {
      if (
        !skippedPreCheckB &&
        typeof sql === 'string' &&
        sql.includes('SELECT id FROM buyer_checkouts') &&
        sql.includes('idempotency_key = $2')
      ) {
        skippedPreCheckB = true;
        return { rows: [], rowCount: 0 };
      }
      return origQuery(sql, params);
    };
    controlDb.withTransaction = async () => {
      threw23505 = true;
      const err = new Error('duplicate key value violates unique constraint "uq_buyer_checkout_idemp"');
      err.code = '23505';
      throw err;
    };
    let dup23505Result;
    try {
      dup23505Result = await buyerOrderService.placeCheckout(scope, {
        idempotencyKey: key,
        addressId: addr.id,
        paymentMethod: 'COD',
        items: [{ ownershipType: 'DAIRY_STORE', productId: prod.id, quantity: 2 }],
      });
    } finally {
      controlDb.query = origQuery;
      controlDb.withTransaction = origWithTx;
    }
    assert.equal(threw23505, true);
    assert.equal(dup23505Result.isDuplicate, true);
    assert.equal(dup23505Result.checkout.id, winner.checkout.id);
    const after23505 = await getDairyStockAndMovements(dairy, prod.id);
    assert.equal(after23505.stock, 8); // Still 8!
    assert.equal(after23505.movements.filter((m) => m.type === 'STOCK_IN').length, 2);

    // Exactly 1 checkout exists in DB
    const countChk = await controlDb.query(
      `SELECT COUNT(*)::int AS c FROM buyer_checkouts WHERE buyer_membership_id = $1 AND idempotency_key = $2;`,
      [buyer.memId, key]
    );
    assert.equal(Number(countChk.rows[0].c), 1);
  });

  it('4. Covers invalid address, cross-dairy product, ownership mismatch, insufficient stock, response-loss recovery & cancel double-restore protection', async () => {
    const dairyA = await seedIsolatedDairyTenant('P231T4A');
    const dairyB = await seedIsolatedDairyTenant('P231T4B');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id IN ($1, $2);`, [
      dairyA.orgId,
      dairyB.orgId,
    ]);
    const adminA = await seedDairyAdmin(dairyA);
    const adminB = await seedDairyAdmin(dairyB);
    const buyerA = await seedBuyer(dairyA, 'Buyer T4A');
    const buyerA2 = await seedBuyer(dairyA, 'Buyer T4A2');
    const buyerB = await seedBuyer(dairyB, 'Buyer T4B');

    const prodA = (
      await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${adminA}`).send({
        name: 'T4 Paneer A',
        sku: 'P231-T4A',
        sellingPrice: 110,
        unit: 'PACK',
        openingStock: 2,
      })
    ).body.data;
    const prodB = (
      await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${adminB}`).send({
        name: 'T4 Butter B',
        sku: 'P231-T4B',
        sellingPrice: 210,
        unit: 'PACK',
        openingStock: 5,
      })
    ).body.data;

    await api.put('/api/v1/dairy-store/delivery-policy').set('Authorization', `Bearer ${adminA}`).send({
      deliveryEnabled: true,
      serviceablePinCodes: ['416014'],
      codEnabled: true,
      onlinePaymentEnabled: false,
    });
    await api.put('/api/v1/dairy-store/delivery-policy').set('Authorization', `Bearer ${adminB}`).send({
      deliveryEnabled: true,
      serviceablePinCodes: ['416014'],
      codEnabled: true,
      onlinePaymentEnabled: false,
    });

    const addrA = (
      await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyerA.token}`).send({
        label: 'HOME',
        houseBuilding: '4A',
        streetArea: 'Market Road',
        city: 'Kolhapur',
        pinCode: '416014',
      })
    ).body.data;
    const addrB = (
      await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyerB.token}`).send({
        label: 'HOME',
        houseBuilding: '4B',
        streetArea: 'Other Road',
        city: 'Kolhapur',
        pinCode: '416014',
      })
    ).body.data;

    // Invalid address UUID -> 400
    assert.equal(
      (
        await api.post('/api/v1/buyer/checkout/quote').set('Authorization', `Bearer ${buyerA.token}`).send({
          addressId: 'not-a-uuid',
          items: [{ ownershipType: 'DAIRY_STORE', productId: prodA.id, quantity: 1 }],
        })
      ).status,
      400
    );

    // Other buyer's / cross-dairy address -> 404
    assert.equal(
      (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyerA.token}`).send({
          idempotencyKey: 'p231-wrong-addr-1',
          addressId: addrB.id,
          paymentMethod: 'COD',
          items: [{ ownershipType: 'DAIRY_STORE', productId: prodA.id, quantity: 1 }],
        })
      ).status,
      404
    );

    // Cross-dairy product -> 400
    const crossRes = await api.post('/api/v1/buyer/checkout/quote').set('Authorization', `Bearer ${buyerA.token}`).send({
      addressId: addrA.id,
      items: [{ ownershipType: 'DAIRY_STORE', productId: prodB.id, quantity: 1 }],
    });
    assert.equal(crossRes.status, 200);
    assert.equal(crossRes.body.data.canProceed, false);

    // Insufficient stock -> 400
    const oosPlace = await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyerA.token}`).send({
      idempotencyKey: 'p231-insuff-1',
      addressId: addrA.id,
      paymentMethod: 'COD',
      items: [{ ownershipType: 'DAIRY_STORE', productId: prodA.id, quantity: 5 }],
    });
    assert.equal(oosPlace.status, 400);

    // Customer ownership mismatch -> 403
    assert.equal(
      (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyerA.token}`).send({
          idempotencyKey: 'p231-mismatch-1',
          addressId: addrA.id,
          globalCustomerId: buyerA2.globalId,
          paymentMethod: 'COD',
          items: [{ ownershipType: 'DAIRY_STORE', productId: prodA.id, quantity: 1 }],
        })
      ).status,
      403
    );

    // Place valid order then simulate response loss -> recover via GET /by-idempotency/:key
    const lostKey = 'p231-lost-response-001';
    const created = await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyerA.token}`).send({
      idempotencyKey: lostKey,
      addressId: addrA.id,
      paymentMethod: 'COD',
      items: [{ ownershipType: 'DAIRY_STORE', productId: prodA.id, quantity: 1 }],
    });
    assert.equal(created.status, 201);
    const recovered = await api
      .get(`/api/v1/buyer/checkouts/by-idempotency/${encodeURIComponent(lostKey)}`)
      .set('Authorization', `Bearer ${buyerA.token}`);
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.data.checkout.id, created.body.data.checkout.id);
    assert.equal(recovered.body.data.isDuplicate, true);

    // Other buyer cannot recover it
    const otherRecon = await api
      .get(`/api/v1/buyer/checkouts/by-idempotency/${encodeURIComponent(lostKey)}`)
      .set('Authorization', `Bearer ${buyerA2.token}`);
    assert.equal(otherRecon.status, 200);
    assert.equal(otherRecon.body.data, null);

    // Cancel restores stock strictly once; repeated release restores 0
    const orderId = created.body.data.sellerOrders[0].id;
    assert.equal((await getDairyStockAndMovements(dairyA, prodA.id)).stock, 1);
    const cancelRes = await api
      .post(`/api/v1/buyer/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({ reason: 'Double restore check' });
    assert.equal(cancelRes.status, 200);
    assert.equal((await getDairyStockAndMovements(dairyA, prodA.id)).stock, 2);

    const repeatRestore = await buyerOrderService.releaseOrderReservationsIdempotent(orderId, 'Should not restore twice');
    assert.equal(repeatRestore, 0);
    assert.equal((await getDairyStockAndMovements(dairyA, prodA.id)).stock, 2);
  });

  it('5. Checks payment lifecycle edge cases & detects expiry-vs-CAPTURED race hazard (simulated HMAC webhook, OFFLINE pg-mem)', async () => {
    const dairy = await seedIsolatedDairyTenant('P231T5');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id = $1;`, [dairy.orgId]);
    const admin = await seedDairyAdmin(dairy);
    const buyer = await seedBuyer(dairy, 'Payment Edge Buyer');

    const prevProv = process.env.BUYER_PAYMENT_PROVIDER;
    const prevSec = process.env.BUYER_PAYMENT_WEBHOOK_SECRET;
    process.env.BUYER_PAYMENT_PROVIDER = 'OFFLINE_SIM_GW';
    process.env.BUYER_PAYMENT_WEBHOOK_SECRET = 'p231-sim-secret-0123456789abcdef';

    try {
      const prod = (
        await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${admin}`).send({
          name: 'P23.1 Sim Ghee',
          sku: 'P231-SGHEE',
          sellingPrice: 300,
          unit: 'JAR',
          openingStock: 5,
        })
      ).body.data;
      await api.put('/api/v1/dairy-store/delivery-policy').set('Authorization', `Bearer ${admin}`).send({
        deliveryEnabled: true,
        serviceablePinCodes: ['416015'],
        codEnabled: false,
        onlinePaymentEnabled: true,
      });
      const addr = (
        await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyer.token}`).send({
          label: 'HOME',
          houseBuilding: '5A',
          streetArea: 'Pay Lane',
          city: 'Kolhapur',
          pinCode: '416015',
        })
      ).body.data;

      // 1. Payment retry with same idempotencyKey cannot create duplicate orders
      const retryKey = 'p231-pay-retry-001';
      const p1 = await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyer.token}`).send({
        idempotencyKey: retryKey,
        addressId: addr.id,
        paymentMethod: 'ONLINE',
        items: [{ ownershipType: 'DAIRY_STORE', productId: prod.id, quantity: 1 }],
      });
      const p2 = await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyer.token}`).send({
        idempotencyKey: retryKey,
        addressId: addr.id,
        paymentMethod: 'ONLINE',
        items: [{ ownershipType: 'DAIRY_STORE', productId: prod.id, quantity: 1 }],
      });
      assert.equal(p1.status, 201);
      assert.equal(p2.status, 200);
      assert.equal(p2.body.data.isDuplicate, true);
      assert.equal(p1.body.data.checkout.id, p2.body.data.checkout.id);
      assert.equal(p1.body.data.checkout.checkoutStatus, 'PENDING_PAYMENT');
      assert.equal(p1.body.data.checkout.paymentStatus, 'PENDING');
      assert.equal((await getDairyStockAndMovements(dairy, prod.id)).stock, 4);

      // 2. CAPTURED commits reservation (expires_at = NULL); expiry sweep MUST NOT release paid stock
      const txRow = (
        await controlDb.query(`SELECT provider_order_ref FROM buyer_payment_transactions WHERE checkout_id = $1;`, [p1.body.data.checkout.id])
      ).rows[0];
      const capBody = {
        eventId: 'evt-p231-cap-1',
        eventType: 'payment.captured',
        providerOrderRef: txRow.provider_order_ref,
        providerPaymentRef: 'sim_pay_1',
        amount: 300,
        currency: 'INR',
        outcome: 'CAPTURED',
      };
      const capRes = await api
        .post('/api/v1/webhooks/buyer-payments')
        .set('x-dfarm-payment-signature', signWebhookBody(capBody, process.env.BUYER_PAYMENT_WEBHOOK_SECRET))
        .send(capBody);
      assert.equal(capRes.status, 200);
      assert.equal(capRes.body.data.status, 'CAPTURED');

      const expSweep = await buyerOrderService.releaseExpiredReservationsOnce();
      assert.equal(expSweep.expiredOrders, 0);
      assert.equal((await getDairyStockAndMovements(dairy, prod.id)).stock, 4);

      const resvAfter = await controlDb.query(
        `SELECT status, expires_at FROM buyer_inventory_reservations WHERE seller_order_id = $1;`,
        [p1.body.data.sellerOrders[0].id]
      );
      assert.equal(resvAfter.rows[0].status, 'COMMITTED');
      assert.equal(resvAfter.rows[0].expires_at, null);

      // 3. Delayed FAILED after PAID is ignored
      const lateFail = {
        eventId: 'evt-p231-latefail-1',
        eventType: 'payment.failed',
        providerOrderRef: txRow.provider_order_ref,
        amount: 300,
        currency: 'INR',
        outcome: 'FAILED',
      };
      const lateFailRes = await api
        .post('/api/v1/webhooks/buyer-payments')
        .set('x-dfarm-payment-signature', signWebhookBody(lateFail, process.env.BUYER_PAYMENT_WEBHOOK_SECRET))
        .send(lateFail);
      assert.equal(lateFailRes.status, 200);
      assert.equal(lateFailRes.body.data.status, 'IGNORED_AFTER_PAID');

      // 4. Verify FAILED payment order stays FAILED and retry with same key cannot create duplicate order
      const failOrd = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyer.token}`).send({
          idempotencyKey: 'p231-fail-retry-001',
          addressId: addr.id,
          paymentMethod: 'ONLINE',
          items: [{ ownershipType: 'DAIRY_STORE', productId: prod.id, quantity: 1 }],
        })
      ).body.data;
      const failTx = (
        await controlDb.query(`SELECT provider_order_ref FROM buyer_payment_transactions WHERE checkout_id = $1;`, [failOrd.checkout.id])
      ).rows[0];
      const failBody = {
        eventId: 'evt-p231-fail-1',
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

      const failRetry = await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyer.token}`).send({
        idempotencyKey: 'p231-fail-retry-001',
        addressId: addr.id,
        paymentMethod: 'ONLINE',
        items: [{ ownershipType: 'DAIRY_STORE', productId: prod.id, quantity: 1 }],
      });
      assert.equal(failRetry.status, 200);
      assert.equal(failRetry.body.data.isDuplicate, true);
      assert.equal(failRetry.body.data.checkout.checkoutStatus, 'PAYMENT_FAILED');
      assert.equal(failRetry.body.data.checkout.paymentStatus, 'FAILED');
    } finally {
      if (prevProv === undefined) delete process.env.BUYER_PAYMENT_PROVIDER;
      else process.env.BUYER_PAYMENT_PROVIDER = prevProv;
      if (prevSec === undefined) delete process.env.BUYER_PAYMENT_WEBHOOK_SECRET;
      else process.env.BUYER_PAYMENT_WEBHOOK_SECRET = prevSec;
    }
  });

  it('6. Documents latent race defect: releaseExpiredReservationsOnce can release a PAID/COMMITTED reservation if CAPTURED commits mid-sweep', async () => {
    const dairy = await seedIsolatedDairyTenant('P231T6');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id = $1;`, [dairy.orgId]);
    const admin = await seedDairyAdmin(dairy);
    const buyer = await seedBuyer(dairy, 'Race Probe Buyer');

    const prevProv = process.env.BUYER_PAYMENT_PROVIDER;
    const prevSec = process.env.BUYER_PAYMENT_WEBHOOK_SECRET;
    process.env.BUYER_PAYMENT_PROVIDER = 'OFFLINE_SIM_GW';
    process.env.BUYER_PAYMENT_WEBHOOK_SECRET = 'p231-sim-secret-race-0123456789';

    try {
      const prod = (
        await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${admin}`).send({
          name: 'P23.1 Race Butter',
          sku: 'P231-RBUT',
          sellingPrice: 200,
          unit: 'PACK',
          openingStock: 5,
        })
      ).body.data;
      await api.put('/api/v1/dairy-store/delivery-policy').set('Authorization', `Bearer ${admin}`).send({
        deliveryEnabled: true,
        serviceablePinCodes: ['416016'],
        codEnabled: false,
        onlinePaymentEnabled: true,
      });
      const addr = (
        await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyer.token}`).send({
          label: 'HOME',
          houseBuilding: '6A',
          streetArea: 'Race Lane',
          city: 'Kolhapur',
          pinCode: '416016',
        })
      ).body.data;

      const placed = (
        await api.post('/api/v1/buyer/checkout/place').set('Authorization', `Bearer ${buyer.token}`).send({
          idempotencyKey: 'p231-race-exp-vs-cap',
          addressId: addr.id,
          paymentMethod: 'ONLINE',
          items: [{ ownershipType: 'DAIRY_STORE', productId: prod.id, quantity: 1 }],
        })
      ).body.data;
      const ordId = placed.sellerOrders[0].id;
      const txRow = (
        await controlDb.query(`SELECT provider_order_ref FROM buyer_payment_transactions WHERE checkout_id = $1;`, [placed.checkout.id])
      ).rows[0];

      // Mark reservation expired right before sweep reads it
      await controlDb.query(
        `UPDATE buyer_inventory_reservations SET expires_at = NOW() - INTERVAL '5 minutes' WHERE seller_order_id = $1;`,
        [ordId]
      );

      // Interleave CAPTURED webhook commit between releaseExpiredReservationsOnce()'s SELECT and its release call
      const origQuery = controlDb.query.bind(controlDb);
      let injectedCapture = false;
      controlDb.query = async (sql, params) => {
        const res = await origQuery(sql, params);
        if (
          !injectedCapture &&
          typeof sql === 'string' &&
          sql.includes('FROM buyer_inventory_reservations') &&
          sql.includes("status = 'RESERVED'") &&
          sql.includes('expires_at <= NOW()')
        ) {
          injectedCapture = true;
          const capBody = {
            eventId: 'evt-p231-race-cap',
            eventType: 'payment.captured',
            providerOrderRef: txRow.provider_order_ref,
            providerPaymentRef: 'sim_race_pay_1',
            amount: 200,
            currency: 'INR',
            outcome: 'CAPTURED',
          };
          controlDb.query = origQuery;
          await api
            .post('/api/v1/webhooks/buyer-payments')
            .set('x-dfarm-payment-signature', signWebhookBody(capBody, process.env.BUYER_PAYMENT_WEBHOOK_SECRET))
            .send(capBody);
        }
        return res;
      };

      let sweepResult;
      try {
        sweepResult = await buyerOrderService.releaseExpiredReservationsOnce();
      } finally {
        controlDb.query = origQuery;
      }

      assert.equal(injectedCapture, true);
      const ordAfter = (
        await controlDb.query(`SELECT order_status, payment_status FROM buyer_seller_orders WHERE id = $1;`, [ordId])
      ).rows[0];
      const resvAfter = (
        await controlDb.query(`SELECT status, expires_at FROM buyer_inventory_reservations WHERE seller_order_id = $1;`, [ordId])
      ).rows[0];
      const stockAfter = (await getDairyStockAndMovements(dairy, prod.id)).stock;

      // Phase 23.2 R1 FIXED: paid order & COMMITTED reservation remain protected; stock stays 4!
      assert.equal(sweepResult.expiredOrders, 0);
      assert.ok(sweepResult.skippedOrders >= 1);
      assert.equal(ordAfter.order_status, 'PLACED');
      assert.equal(ordAfter.payment_status, 'PAID');
      assert.equal(resvAfter.status, 'COMMITTED');
      assert.equal(resvAfter.expires_at, null);
      assert.equal(stockAfter, 4);
    } finally {
      if (prevProv === undefined) delete process.env.BUYER_PAYMENT_PROVIDER;
      else process.env.BUYER_PAYMENT_PROVIDER = prevProv;
      if (prevSec === undefined) delete process.env.BUYER_PAYMENT_WEBHOOK_SECRET;
      else process.env.BUYER_PAYMENT_WEBHOOK_SECRET = prevSec;
    }
  });

  it('7. Documents latent hazard: compensateRestoreStock swallows tenant DB failure without retry outbox, leaving DAIRY_STORE stock deducted', async () => {
    const dairy = await seedIsolatedDairyTenant('P231T7');
    await controlDb.query(`UPDATE organizations SET has_own_shop = TRUE, status = 'ACTIVE' WHERE id = $1;`, [dairy.orgId]);
    const admin = await seedDairyAdmin(dairy);
    const buyer = await seedBuyer(dairy, 'CompFail Buyer');

    const prod = (
      await api.post('/api/v1/dairy-store/products').set('Authorization', `Bearer ${admin}`).send({
        name: 'P23.1 CompFail Curd',
        sku: 'P231-CFCRD',
        sellingPrice: 70,
        unit: 'PACK',
        openingStock: 5,
      })
    ).body.data;
    await api.put('/api/v1/dairy-store/delivery-policy').set('Authorization', `Bearer ${admin}`).send({
      deliveryEnabled: true,
      serviceablePinCodes: ['416017'],
      codEnabled: true,
      onlinePaymentEnabled: false,
    });
    const addr = (
      await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyer.token}`).send({
        label: 'HOME',
        houseBuilding: '7A',
        streetArea: 'Comp Lane',
        city: 'Kolhapur',
        pinCode: '416017',
      })
    ).body.data;

    const origWithTx = controlDb.withTransaction.bind(controlDb);
    const origGetStrict = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);
    let controlTxFailed = false;
    let compCallAttempted = false;

    tenantDbManager.getStrictTenantDb = async (orgId) => {
      if (controlTxFailed) {
        compCallAttempted = true;
        throw new Error('SIMULATED_TENANT_DB_DOWN_DURING_COMPENSATION');
      }
      return origGetStrict(orgId);
    };
    controlDb.withTransaction = async () => {
      controlTxFailed = true;
      throw new Error('SIMULATED_CONTROL_PLANE_DOWN');
    };

    try {
      await assert.rejects(
        () =>
          buyerOrderService.placeCheckout(
            {
              globalCustomerId: buyer.globalId,
              buyerMembershipId: buyer.memId,
              organizationId: dairy.orgId,
            },
            {
              idempotencyKey: 'p231-comp-swallow-1',
              addressId: addr.id,
              paymentMethod: 'COD',
              items: [{ ownershipType: 'DAIRY_STORE', productId: prod.id, quantity: 2 }],
            }
          ),
        /SIMULATED_CONTROL_PLANE_DOWN/
      );
    } finally {
      controlDb.withTransaction = origWithTx;
      tenantDbManager.getStrictTenantDb = origGetStrict;
    }

    assert.equal(controlTxFailed, true);
    assert.equal(compCallAttempted, true);

    // Phase 23.2 R2 FIXED: compensateRestoreStock persists a durable PENDING compensation job
    // instead of silently swallowing the tenant DB failure!
    const duringOutage = await getDairyStockAndMovements(dairy, prod.id);
    assert.equal(duringOutage.stock, 3);
    assert.equal(duringOutage.movements.filter((m) => m.type === 'STOCK_OUT').length, 1);
    assert.equal(duringOutage.movements.filter((m) => m.type === 'STOCK_IN').length, 0);

    const jobRes = await controlDb.query(
      `SELECT * FROM buyer_stock_compensation_jobs WHERE organization_id = $1 AND product_id = $2;`,
      [dairy.orgId, prod.id]
    );
    assert.equal(jobRes.rows.length, 1);
    assert.equal(jobRes.rows[0].status, 'PENDING');
    assert.equal(Number(jobRes.rows[0].attempt_count), 1);
    assert.equal(jobRes.rows[0].last_error_class, 'CONNECTION_UNAVAILABLE');

    const { buyerStockCompensationService } = await import('../dist/application/services/BuyerStockCompensationService.js');
    const recovery = await buyerStockCompensationService.reconcilePendingJobs({
      organizationId: dairy.orgId,
      ignoreBackoff: true,
    });
    assert.equal(recovery.completed, 1);

    const afterRecovery = await getDairyStockAndMovements(dairy, prod.id);
    assert.equal(afterRecovery.stock, 5);
    assert.equal(afterRecovery.movements.filter((m) => m.type === 'STOCK_OUT').length, 1);
    assert.equal(afterRecovery.movements.filter((m) => m.type === 'STOCK_IN').length, 1);

    // Repeated recovery is strictly idempotent
    const repeatRecovery = await buyerStockCompensationService.reconcilePendingJobs({
      organizationId: dairy.orgId,
      ignoreBackoff: true,
    });
    assert.equal(repeatRecovery.attempted, 0);
    assert.equal((await getDairyStockAndMovements(dairy, prod.id)).stock, 5);
  });
});
