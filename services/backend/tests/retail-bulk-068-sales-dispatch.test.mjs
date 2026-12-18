import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';

describe('DFarm Phase 2A (Migration 068): Retail Milk Sales & Bulk Milk Dispatch', () => {
  let tenantA;
  let tenantB;
  let farmerA1;
  let farmerA2;
  let farmerB1;
  let platformAdminToken;
  let operatorToken;

  before(async () => {
    tenantA = await seedIsolatedDairyTenant({ dairyName: 'Sahyadri Phase2A Dairy' });
    tenantB = await seedIsolatedDairyTenant({ dairyName: 'Kaveri Rival Dairy' });

    farmerA1 = await seedApprovedFarmer(tenantA, {
      farmerCode: 'P2A-101',
      fullName: 'Madhav Kulkarni',
      milkCategory: 'COW',
    });
    farmerA2 = await seedApprovedFarmer(tenantA, {
      farmerCode: 'P2A-102',
      fullName: 'Sunita Shinde',
      milkCategory: 'BUFFALO',
    });
    farmerB1 = await seedApprovedFarmer(tenantB, {
      farmerCode: 'P2B-201',
      fullName: 'Rival Farmer B',
      milkCategory: 'COW',
    });

    operatorToken = tenantA.operatorToken;

    const platUserId = crypto.randomUUID();
    await tenantA.controlDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, $2, 'plat_admin_p2a', 'Blocked Super Admin', 'plat_p2a@platform.test', '+919800000001', 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE', NOW(), NOW());`,
      [platUserId, tenantA.orgId]
    );
    platformAdminToken = tokenService.signToken({
      userId: platUserId,
      organizationId: tenantA.orgId,
      role: 'SUPER_ADMIN',
      userRole: 'SUPER_ADMIN',
      actorType: 'STAFF',
      fullName: 'Blocked Super Admin',
      phoneNumber: '+919800000001',
    });

    // Configure milk sales rates for tenantA centerA (COW=58, BUFFALO=72, MIXED=64)
    for (const cfg of [
      { milkCategory: 'COW', ratePerLiter: 58 },
      { milkCategory: 'BUFFALO', ratePerLiter: 72 },
      { milkCategory: 'MIXED', ratePerLiter: 64 },
    ]) {
      const r = await api
        .post('/api/v1/sales/rates')
        .set('Authorization', `Bearer ${tenantA.adminToken}`)
        .send({
          centerId: tenantA.centerAId,
          milkCategory: cfg.milkCategory,
          ratePerLiter: cfg.ratePerLiter,
          pricingMode: 'FLAT_PER_LITER',
        });
      assert.equal(r.status, 201, JSON.stringify(r.body));
    }

    // Seed procurement intake for source_procurement_liters reconciliation snapshot
    await tenantA.tenantDb.query(
      `INSERT INTO collection_shifts (center_id, shift_type, start_time, end_time, grace_period_minutes, is_active)
       VALUES ($1, 'MORNING', '05:00:00'::time, '21:00:00'::time, 30, TRUE)
       ON CONFLICT (center_id, shift_type) DO NOTHING;`,
      [tenantA.centerAId]
    );
    const shiftRes = await tenantA.tenantDb.query(
      `SELECT id FROM collection_shifts WHERE center_id = $1 AND shift_type = 'MORNING' LIMIT 1;`,
      [tenantA.centerAId]
    );
    const collSessionId = crypto.randomUUID();
    await tenantA.tenantDb.query(
      `INSERT INTO collection_sessions (
         id, center_id, customer_id, business_date, shift_id, shift_type,
         selected_milk_category, identification_method, session_state,
         intake_sequence_uuid, started_at, completed_at, operator_id, device_id
       ) VALUES (
         $1, $2, $3, '2026-12-10', $4, 'MORNING',
         'COW', 'SUPERVISOR_MANUAL', 'COMPLETED',
         gen_random_uuid(), NOW(), NOW(), $5, 'KIOSK-P2A'
       );`,
      [collSessionId, tenantA.centerAId, farmerA1.customerId, shiftRes.rows[0].id, tenantA.operatorId]
    );
    const kioskId = crypto.randomUUID();
    await tenantA.tenantDb.query(
      `INSERT INTO kiosk_shift_sessions (
         id, session_code, organization_id, center_id, business_date, shift, status, opening_operator_id, device_identifier
       ) VALUES ($1, 'SES-P2A-01', $2, $3, '2026-12-10', 'MORNING', 'CLOSED', $4, 'KIOSK-P2A');`,
      [kioskId, tenantA.orgId, tenantA.centerAId, tenantA.operatorId]
    );
    const chartId = crypto.randomUUID();
    const versionId = crypto.randomUUID();
    await tenantA.tenantDb.query(
      `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active, created_at)
       VALUES ($1, $2, $3, 'Phase2A Test Cow Chart', 'COW', 'GRID', TRUE, NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [chartId, tenantA.orgId, tenantA.centerAId]
    );
    await tenantA.tenantDb.query(
      `INSERT INTO rate_chart_versions (id, rate_chart_id, version_number, effective_from, is_approved, status, approved_by, approved_at, created_at)
       VALUES ($1, $2, 1, '2020-01-01T00:00:00Z', TRUE, 'PUBLISHED', $3, NOW(), NOW());`,
      [versionId, chartId, tenantA.adminId]
    );
    const collId = crypto.randomUUID();
    await tenantA.tenantDb.query(
      `INSERT INTO milk_collections (
         id, organization_id, center_id, session_id, kiosk_shift_session_id, customer_id,
         business_date, shift_type, milk_category, net_weight,
         fat_percentage, snf_percentage, applied_rate_per_unit,
         total_amount, rate_chart_version_id,
         client_intake_uuid, idempotency_key, transaction_status, created_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         '2026-12-10', 'MORNING', 'COW', 500.000,
         4.2, 8.5, 45.00,
         22500.00, $7,
         $1, $8, 'COMPLETED', '2026-12-10T08:00:00.000Z'
       );`,
      [collId, tenantA.orgId, tenantA.centerAId, collSessionId, kioskId, farmerA1.customerId, versionId, `COLL-${collId}`]
    );
  });

  it('1. Retail Walk-in Cash, Online/UPI, Bank, and Multi-Line Discount Sales + Treasury Inflows', async () => {
    // 1a. Walk-in Cash Sale (2.5 L COW @ 58 = 145.00)
    const cashRes = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p2a-ret-cash-1',
        centerId: tenantA.centerAId,
        buyerName: 'Walk-in Counter Guest',
        milkCategory: 'COW',
        quantityLiters: 2.5,
        paymentMode: 'CASH',
        businessDate: '2026-12-10',
        shift: 'MORNING',
      });
    assert.equal(cashRes.status, 201, JSON.stringify(cashRes.body));
    assert.equal(cashRes.body.data.grossAmount, 145);
    assert.equal(cashRes.body.data.netAmount, 145);
    assert.equal(cashRes.body.data.paidAmount, 145);
    assert.equal(cashRes.body.data.outstandingAmount, 0);
    assert.equal(cashRes.body.data.paymentStatus, 'PAID');
    assert.equal(cashRes.body.data.ledgerTransactionId, null);
    assert.ok(cashRes.body.data.cashLedgerEntryId);
    assert.ok(cashRes.body.data.invoiceNumber);
    assert.ok(cashRes.body.data.receiptNumber);

    // 1b. Retail ONLINE Sale
    const onlineRes = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p2a-ret-online-1',
        centerId: tenantA.centerAId,
        buyerName: 'UPI Walk-in',
        milkCategory: 'BUFFALO',
        quantityLiters: 3,
        paymentMode: 'ONLINE',
        paymentReference: 'UPI-REF-8891',
        businessDate: '2026-12-10',
      });
    assert.equal(onlineRes.status, 201, JSON.stringify(onlineRes.body));
    assert.equal(onlineRes.body.data.grossAmount, 216);
    assert.equal(onlineRes.body.data.paymentMode, 'ONLINE');
    assert.equal(onlineRes.body.data.paymentStatus, 'PAID');

    // 1c. Retail BANK_TRANSFER Sale
    const bankRes = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p2a-ret-bank-1',
        centerId: tenantA.centerAId,
        buyerName: 'Hotel Annapurna',
        milkCategory: 'MIXED',
        quantityLiters: 10,
        ratePerLiter: 65,
        paymentMode: 'BANK_TRANSFER',
        paymentReference: 'NEFT-HOTEL-10',
        businessDate: '2026-12-10',
      });
    assert.equal(bankRes.status, 201, JSON.stringify(bankRes.body));
    assert.equal(bankRes.body.data.grossAmount, 650);
    assert.equal(bankRes.body.data.paymentMode, 'BANK_TRANSFER');

    // 1d. Multi-line MIXED payment (Cash + UPI) with discount on POS sale
    const mixedRes = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p2a-ret-mixed-1',
        centerId: tenantA.centerAId,
        buyerName: 'Multi-Line Mixed Guest',
        items: [
          { milkCategory: 'COW', quantityLiters: 2, ratePerLiter: 60 },
          { milkCategory: 'BUFFALO', quantityLiters: 1, ratePerLiter: 80 },
        ],
        discountAmount: 10,
        paymentMode: 'MIXED',
        paymentAllocations: [
          { paymentMode: 'CASH', amount: 100 },
          { paymentMode: 'UPI', amount: 90, paymentReference: 'GPAY-90' },
        ],
        businessDate: '2026-12-10',
      });
    assert.equal(mixedRes.status, 201, JSON.stringify(mixedRes.body));
    assert.equal(mixedRes.body.data.grossAmount, 200);
    assert.equal(mixedRes.body.data.discountAmount, 10);
    assert.equal(mixedRes.body.data.netAmount, 190);
    assert.equal(mixedRes.body.data.paidAmount, 190);
    assert.equal(mixedRes.body.data.paymentStatus, 'PAID');
    assert.equal(mixedRes.body.data.items.length, 2);
    assert.equal(mixedRes.body.data.payments.length, 2);

    // 1e. Walk-in credit or over-discount rejected
    const walkInCredit = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p2a-ret-walkin-credit-fail',
        centerId: tenantA.centerAId,
        buyerName: 'Anonymous Stranger',
        milkCategory: 'COW',
        quantityLiters: 1,
        paymentMode: 'CREDIT_LEDGER',
      });
    assert.equal(walkInCredit.status, 400);
    assert.equal(walkInCredit.body.error.code, 'INVALID_SALE');

    const walkInPartial = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p2a-ret-walkin-partial-fail',
        centerId: tenantA.centerAId,
        buyerName: 'Anonymous Stranger',
        milkCategory: 'COW',
        quantityLiters: 5,
        ratePerLiter: 60,
        paymentMode: 'CASH',
        paidAmount: 100,
      });
    assert.equal(walkInPartial.status, 400);
    assert.equal(walkInPartial.body.error.code, 'INVALID_SALE');
  });

  it('2. Retail Credit Sale, Partial Payments, Customer Outstanding, Balanced Double-Entry Returns & Cancellations', async () => {
    // 2a. Create CREDIT_LEDGER sale with partial Rs 100 cash upfront on Rs 500 net (10L @ 50)
    const creditSale = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p2a-ret-credit-part-1',
        centerId: tenantA.centerAId,
        customerId: farmerA1.customerId,
        milkCategory: 'COW',
        quantityLiters: 10,
        ratePerLiter: 50,
        paymentMode: 'CREDIT_LEDGER',
        paidAmount: 100,
        businessDate: '2026-12-10',
      });
    assert.equal(creditSale.status, 201, JSON.stringify(creditSale.body));
    const saleId = creditSale.body.data.id;
    assert.equal(creditSale.body.data.grossAmount, 500);
    assert.equal(creditSale.body.data.paidAmount, 100);
    assert.equal(creditSale.body.data.outstandingAmount, 400);
    assert.equal(creditSale.body.data.paymentStatus, 'PARTIALLY_PAID');
    assert.ok(creditSale.body.data.ledgerTransactionId);

    // Check double-entry ledger lines on CREDIT_LEDGER sale (DEBIT CUSTOMER_PAYABLE, CREDIT MILK_SALES_REVENUE)
    const leRes = await tenantA.tenantDb.query(
      `SELECT account_type, entry_type, amount FROM ledger_entries WHERE transaction_id = $1 ORDER BY entry_type ASC;`,
      [creditSale.body.data.ledgerTransactionId]
    );
    assert.equal(leRes.rows.length, 2);
    const creditLine = leRes.rows.find((r) => r.entry_type === 'CREDIT');
    const debitLine = leRes.rows.find((r) => r.entry_type === 'DEBIT');
    assert.equal(debitLine.account_type, 'CUSTOMER_PAYABLE');
    assert.equal(creditLine.account_type, 'MILK_SALES_REVENUE');
    assert.equal(Number(debitLine.amount), 500);

    // Check customer ledger balance after 500 debit + 100 upfront credit = -400
    const acctBefore = await tenantA.tenantDb.query(
      `SELECT current_balance FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1;`,
      [farmerA1.customerId, tenantA.orgId]
    );
    assert.equal(Number(acctBefore.rows[0].current_balance), -400);

    // 2b. Check customer outstanding endpoint
    const out1 = await api
      .get(`/api/v1/sales/retail/outstanding/${farmerA1.customerId}`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`);
    assert.equal(out1.status, 200, JSON.stringify(out1.body));
    assert.equal(out1.body.data.summary.outstandingReceivableAmount, 400);
    assert.equal(out1.body.data.summary.openCreditSalesCount, 1);

    // 2c. Subsequent partial payment via UPI Rs 150 -> remaining outstanding becomes Rs 250
    const pay1 = await api
      .post(`/api/v1/sales/retail/${saleId}/payments`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        amount: 150,
        paymentMode: 'UPI',
        paymentReference: 'UPI-CUST-150',
        paymentDate: '2026-12-10',
        idempotencyKey: 'p2a-ret-pay-150',
      });
    assert.equal(pay1.status, 201, JSON.stringify(pay1.body));
    assert.equal(pay1.body.data.paidAmount, 250);
    assert.equal(pay1.body.data.outstandingAmount, 250);
    assert.equal(pay1.body.data.paymentStatus, 'PARTIALLY_PAID');

    // Over-payment rejected
    const overPay = await api
      .post(`/api/v1/sales/retail/${saleId}/payments`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        amount: 250.01,
        paymentMode: 'CASH',
        idempotencyKey: 'p2a-ret-overpay-fail',
      });
    assert.equal(overPay.status, 409);
    assert.equal(overPay.body.error.code, 'INVALID_SALE');

    // Idempotency conflict on pay key
    const conflictPay = await api
      .post(`/api/v1/sales/retail/${saleId}/payments`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        amount: 200,
        paymentMode: 'UPI',
        idempotencyKey: 'p2a-ret-pay-150',
      });
    assert.equal(conflictPay.status, 409);
    assert.equal(conflictPay.body.error.code, 'IDEMPOTENCY_CONFLICT');

    // 2d. Return 2L (Rs 100) via LEDGER_CREDIT -> netAmount becomes 400, paid 250, outstanding becomes 150
    const retLedger = await api
      .post(`/api/v1/sales/retail/${saleId}/return`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        returnQuantityLiters: 2,
        reason: 'Sour milk reported on delivery',
        refundMode: 'LEDGER_CREDIT',
        idempotencyKey: 'p2a-ret-return-ledger-1',
      });
    assert.equal(retLedger.status, 200, JSON.stringify(retLedger.body));
    assert.equal(retLedger.body.data.netAmount, 400);
    assert.equal(retLedger.body.data.outstandingAmount, 150);

    // Verify return posted balanced ledger_entries (DEBIT MILK_SALES_REVENUE + CREDIT CUSTOMER_PAYABLE)
    const retTxnId = retLedger.body.returnRecord.ledger_transaction_id;
    assert.ok(retTxnId);
    const retLe = await tenantA.tenantDb.query(
      `SELECT account_type, entry_type, amount FROM ledger_entries WHERE transaction_id = $1;`,
      [retTxnId]
    );
    assert.equal(retLe.rows.length, 2);
    assert.equal(retLe.rows.find((r) => r.entry_type === 'DEBIT').account_type, 'MILK_SALES_REVENUE');
    assert.equal(retLe.rows.find((r) => r.entry_type === 'CREDIT').account_type, 'CUSTOMER_PAYABLE');

    // Verify customer ledger balance now matches -150 (-400 + 150 + 100)
    const acctAfterRet = await tenantA.tenantDb.query(
      `SELECT current_balance FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1;`,
      [farmerA1.customerId, tenantA.orgId]
    );
    assert.equal(Number(acctAfterRet.rows[0].current_balance), -150);

    // 2e. Create a separate sale for farmerA2 and cancel it -> cash & ledger net to zero
    const saleToCancel = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p2a-ret-for-cancel-1',
        centerId: tenantA.centerAId,
        customerId: farmerA2.customerId,
        milkCategory: 'BUFFALO',
        quantityLiters: 5,
        ratePerLiter: 70,
        paymentMode: 'CREDIT_LEDGER',
        paidAmount: 100,
        businessDate: '2026-12-10',
      });
    assert.equal(saleToCancel.status, 201);
    const cancelRes = await api
      .post(`/api/v1/sales/retail/${saleToCancel.body.data.id}/cancel`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        reason: 'Duplicate invoice billed to wrong customer',
        idempotencyKey: 'p2a-cancel-1',
      });
    assert.equal(cancelRes.status, 200, JSON.stringify(cancelRes.body));
    assert.equal(cancelRes.body.data.status, 'CANCELLED');
    assert.equal(cancelRes.body.data.paymentStatus, 'VOIDED');
    assert.equal(cancelRes.body.data.netAmount, 0);
    assert.equal(cancelRes.body.data.paidAmount, 0);

    // Ledger balance for farmerA2 nets back to exactly 0!
    const acctA2 = await tenantA.tenantDb.query(
      `SELECT current_balance FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1;`,
      [farmerA2.customerId, tenantA.orgId]
    );
    assert.equal(Number(acctA2.rows[0].current_balance), 0);

    // Check atomic correction endpoint (cancels old sale + creates replacement linked via correctedFromSaleId)
    const wrongSale = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p2a-wrong-sale-1',
        centerId: tenantA.centerAId,
        buyerName: 'Wrong Qty Walkin',
        milkCategory: 'COW',
        quantityLiters: 4,
        ratePerLiter: 60,
        paymentMode: 'CASH',
        businessDate: '2026-12-10',
      });
    assert.equal(wrongSale.status, 201);
    const corrRes = await api
      .post(`/api/v1/sales/retail/${wrongSale.body.data.id}/correct`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        reason: 'Entered 4L instead of 3L',
        idempotencyKey: 'p2a-corr-1',
        replacementSale: {
          idempotencyKey: 'p2a-corr-1-repl',
          centerId: tenantA.centerAId,
          buyerName: 'Corrected Qty Walkin',
          milkCategory: 'COW',
          quantityLiters: 3,
          ratePerLiter: 60,
          paymentMode: 'CASH',
          businessDate: '2026-12-10',
        },
      });
    assert.equal(corrRes.status, 200, JSON.stringify(corrRes.body));
    assert.equal(corrRes.body.cancelledSale.status, 'CANCELLED');
    assert.equal(corrRes.body.replacementSale.correctedFromSaleId, wrongSale.body.data.id);
    assert.equal(corrRes.body.replacementSale.netAmount, 180);

    // Check daily retail summary endpoint
    const sumRes = await api
      .get('/api/v1/sales/retail/summary?date=2026-12-10')
      .set('Authorization', `Bearer ${tenantA.adminToken}`);
    assert.equal(sumRes.status, 200, JSON.stringify(sumRes.body));
    assert.ok(sumRes.body.data.totalSalesCount >= 6);
    assert.ok(sumRes.body.data.cancelledSalesCount >= 2);
    assert.ok(Array.isArray(sumRes.body.data.paymentModeTotals));
  });

  it('3. Backward-Compatible RFID /api/v1/sales Debit Flow Preserved with organization_id Parity', async () => {
    const issueRes = await api
      .post('/api/v1/rfid/dairy-debit')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        cardUid: 'CC:DD:EE:01',
        issuedLabel: 'Staff Milk Debit Card',
        assignedCenterId: tenantA.centerAId,
        linkedCustomerId: farmerA1.customerId,
        maxDailyLiters: 20,
      });
    assert.equal(issueRes.status, 201, JSON.stringify(issueRes.body));

    const rfidSale = await api
      .post('/api/v1/sales')
      .set('Authorization', `Bearer ${tenantA.operatorToken}`)
      .send({
        idempotencyKey: 'p2a-rfid-sale-1',
        centerId: tenantA.centerAId,
        cardUid: 'CC:DD:EE:01',
        milkCategory: 'COW',
        quantityLiters: 2,
        businessDate: '2026-12-10',
        shift: 'MORNING',
      });
    assert.equal(rfidSale.status, 201, JSON.stringify(rfidSale.body));
    assert.equal(rfidSale.body.data.totalAmount, 116); // 2 * 58

    const entriesRes = await tenantA.tenantDb.query(
      `SELECT e.organization_id, e.account_type, e.entry_type, e.amount
       FROM dairy_sales_ledger_entries e
       JOIN dairy_sales_ledger_journals j ON j.id = e.journal_id
       WHERE j.dairy_milk_sale_id = $1;`,
      [rfidSale.body.data.id]
    );
    assert.equal(entriesRes.rows.length, 2);
    assert.equal(entriesRes.rows[0].organization_id, tenantA.orgId);

    const listRfid = await api
      .get('/api/v1/sales?limit=10')
      .set('Authorization', `Bearer ${tenantA.adminToken}`);
    assert.equal(listRfid.status, 200);
    assert.ok(listRfid.body.data.some((s) => s.id === rfidSale.body.data.id));
  });

  it('4. Bulk Buyers Lifecycle, Rate Agreements, Soft Deactivation & Strict Bulk Dispatch State Machine', async () => {
    // 4a. Create Bulk Buyer + Rate Agreement
    const buyerRes = await api
      .post('/api/v1/sales/bulk-buyers')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        buyerCode: 'PLANT-MHS-01',
        name: 'Mahanand Dairy Plant',
        buyerType: 'MILK_PLANT',
        contactPerson: 'S. Deshmukh',
        phoneNumber: '+919900112233',
        defaultCowRate: 48,
        defaultMixedRate: 51,
        paymentTermsDays: 15,
      });
    assert.equal(buyerRes.status, 201, JSON.stringify(buyerRes.body));
    const buyerId = buyerRes.body.data.id;

    // Update buyer contact
    const buyerUpd = await api
      .patch(`/api/v1/sales/bulk-buyers/${buyerId}`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({ gstNumber: '27AAACB1234F1Z5', defaultMixedRate: 52 });
    assert.equal(buyerUpd.status, 200, JSON.stringify(buyerUpd.body));
    assert.equal(buyerUpd.body.data.defaultMixedRate, 52);

    // Create Buyer-Specific Rate Agreement (auto-resolved when creating dispatch without ratePerLiter)
    const agrRes = await api
      .post(`/api/v1/sales/bulk-buyers/${buyerId}/rates`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        milkCategory: 'MIXED',
        agreedRatePerLiter: 55,
        effectiveFrom: '2026-12-01',
        agreementReference: 'MOU-2026-DEC',
      });
    assert.equal(agrRes.status, 201, JSON.stringify(agrRes.body));

    // 4b. DRAFT dispatch -> DISPATCHED -> Settlement MUST be blocked while DRAFT & DISPATCHED!
    const draftRes = await api
      .post('/api/v1/sales/bulk-dispatch')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p2a-disp-draft-1',
        centerId: tenantA.centerAId,
        buyerId,
        dispatchDate: '2026-12-10',
        milkCategory: 'MIXED',
        dispatchedQuantityLiters: 100,
        status: 'DRAFT',
        tankerNumber: 'MH-12-DT-9901',
      });
    assert.equal(draftRes.status, 201, JSON.stringify(draftRes.body));
    const dispatchId = draftRes.body.data.id;
    assert.equal(draftRes.body.data.status, 'DRAFT');
    assert.equal(draftRes.body.data.ratePerLiter, 55); // Resolved from buyer agreement!
    assert.equal(draftRes.body.data.dispatchRateMode, 'BUYER_AGREEMENT');
    assert.equal(draftRes.body.data.grossDispatchValue, 5500);
    assert.equal(draftRes.body.data.acceptedValue, 0);
    assert.equal(draftRes.body.data.netReceivableAmount, 0);
    assert.equal(draftRes.body.data.sourceProcurementLiters, 500);

    // Block settlement while DRAFT
    const settleDraft = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/settle`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        amount: 1000,
        paymentChannel: 'BANK_TRANSFER',
        paymentReference: 'PREMATURE-DRAFT',
        idempotencyKey: 'p2a-settle-draft-fail',
      });
    assert.equal(settleDraft.status, 409);
    assert.equal(settleDraft.body.error.code, 'DISPATCH_NOT_ACCEPTED');

    // Issue DRAFT -> DISPATCHED
    const issueRes = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/dispatch`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({});
    assert.equal(issueRes.status, 200, JSON.stringify(issueRes.body));
    assert.equal(issueRes.body.data.status, 'DISPATCHED');

    // Strict rule: Settlement MUST be blocked while DISPATCHED!
    const settleDispatched = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/settle`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        amount: 1000,
        paymentChannel: 'BANK_TRANSFER',
        paymentReference: 'PREMATURE-DISP',
        idempotencyKey: 'p2a-settle-disp-fail',
      });
    assert.equal(settleDispatched.status, 409);
    assert.equal(settleDispatched.body.error.code, 'DISPATCH_NOT_ACCEPTED');

    // Negative quantity and conservation violations rejected before acceptance
    const negQty = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/receive`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        acceptedQuantityLiters: -5,
        rejectedQuantityLiters: 0,
      });
    assert.equal(negQty.status, 400);
    assert.equal(negQty.body.error.code, 'INVALID_DISPATCH');

    const badCons = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/receive`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        acceptedQuantityLiters: 90,
        rejectedQuantityLiters: 5,
        shortageLiters: 1, // 90+5+1=96 != 100!
      });
    assert.equal(badCons.status, 400);
    assert.equal(badCons.body.error.code, 'INVALID_DISPATCH');

    // 4c. Valid receipt/acceptance: 95L accepted + 3L rejected + 2L shortage = 100L; rate=55 -> 5225 - 225 deduction = 5000 net receivable
    const receiveRes = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/receive`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        acceptedQuantityLiters: 95,
        rejectedQuantityLiters: 3,
        shortageLiters: 2,
        deductionAdjustmentAmount: 225,
        acceptedFatPercentage: 4.1,
        acceptedSnfPercentage: 8.4,
        acceptedClrDensity: 28.5,
      });
    assert.equal(receiveRes.status, 200, JSON.stringify(receiveRes.body));
    assert.equal(receiveRes.body.data.status, 'PARTIALLY_ACCEPTED');
    assert.equal(receiveRes.body.data.shortageLiters, 2);
    assert.equal(receiveRes.body.data.acceptedValue, 5225);
    assert.equal(receiveRes.body.data.netReceivableAmount, 5000);

    // 4d. Partial settlement Rs 2000 + Zero-tolerance over-settlement check (+0.01 rejected!)
    const partSettle = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/settle`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        amount: 2000,
        paymentChannel: 'BANK_TRANSFER',
        paymentReference: 'NEFT-MHS-01',
        settlementDate: '2026-12-10',
        idempotencyKey: 'p2a-settle-part-1',
      });
    assert.equal(partSettle.status, 200, JSON.stringify(partSettle.body));
    assert.equal(partSettle.body.data.settledAmount, 2000);
    assert.equal(partSettle.body.data.outstandingReceivableAmount, 3000);
    assert.equal(partSettle.body.data.paymentStatus, 'PARTIALLY_PAID');

    // Idempotent replay vs conflict check
    const replaySettle = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/settle`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        amount: 2000,
        paymentChannel: 'BANK_TRANSFER',
        paymentReference: 'NEFT-MHS-01',
        settlementDate: '2026-12-10',
        idempotencyKey: 'p2a-settle-part-1',
      });
    assert.equal(replaySettle.status, 200);
    assert.equal(replaySettle.body.isIdempotentReplay, true);

    const conflictSettle = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/settle`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        amount: 2100,
        paymentChannel: 'BANK_TRANSFER',
        paymentReference: 'NEFT-MHS-CONFLICT',
        settlementDate: '2026-12-10',
        idempotencyKey: 'p2a-settle-part-1',
      });
    assert.equal(conflictSettle.status, 409);
    assert.equal(conflictSettle.body.error.code, 'IDEMPOTENCY_CONFLICT');

    // Zero +0.01 slack! 3000.01 against remaining 3000.00 MUST fail with SETTLEMENT_EXCEEDS_RECEIVABLE!
    const onePaisaOver = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/settle`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        amount: 3000.01,
        paymentChannel: 'BANK_TRANSFER',
        paymentReference: 'NEFT-OVER-1PAISA',
        idempotencyKey: 'p2a-settle-1paisa-over',
      });
    assert.equal(onePaisaOver.status, 409);
    assert.equal(onePaisaOver.body.error.code, 'SETTLEMENT_EXCEEDS_RECEIVABLE');

    // Concurrent settlement protection: two simultaneous Rs 3000 requests -> only 1 succeeds!
    const [c1, c2] = await Promise.all([
      api
        .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/settle`)
        .set('Authorization', `Bearer ${tenantA.adminToken}`)
        .send({
          amount: 3000,
          paymentChannel: 'BANK_TRANSFER',
          paymentReference: 'CONC-1',
          idempotencyKey: 'p2a-conc-settle-1',
        }),
      api
        .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/settle`)
        .set('Authorization', `Bearer ${tenantA.adminToken}`)
        .send({
          amount: 3000,
          paymentChannel: 'BANK_TRANSFER',
          paymentReference: 'CONC-2',
          idempotencyKey: 'p2a-conc-settle-2',
        }),
    ]);
    const statuses = [c1.status, c2.status].sort();
    assert.deepEqual(statuses, [200, 409], `Expected one 200 and one 409: ${c1.status}/${c2.status}`);
    const winner = c1.status === 200 ? c1 : c2;
    assert.equal(winner.body.data.status, 'SETTLED');
    assert.equal(winner.body.data.settledAmount, 5000);
    assert.equal(winner.body.data.outstandingReceivableAmount, 0);

    // Additional settlement on SETTLED dispatch rejected with DISPATCH_ALREADY_SETTLED
    const afterSettled = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/settle`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        amount: 10,
        paymentChannel: 'CASH',
        paymentReference: 'EXTRA',
        idempotencyKey: 'p2a-after-settled-fail',
      });
    assert.equal(afterSettled.status, 409);
    assert.equal(afterSettled.body.error.code, 'DISPATCH_ALREADY_SETTLED');

    // Cannot cancel while posted settlements exist
    const cancelBlocked = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/cancel`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({ reason: 'Try canceling settled dispatch' });
    assert.equal(cancelBlocked.status, 409);

    // 4e. Reverse settlement via compensating OUTFLOW, preserving original posted records!
    const secondSettlementId = winner.body.settlement.id;
    const revRes = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispatchId}/settlements/${secondSettlementId}/reverse`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        reason: 'NEFT UTR bounced by plant bank',
        idempotencyKey: 'p2a-rev-settle-1',
      });
    assert.equal(revRes.status, 200, JSON.stringify(revRes.body));
    assert.equal(revRes.body.settlement.status, 'REVERSED');
    assert.equal(revRes.body.data.settledAmount, 2000);
    assert.equal(revRes.body.data.outstandingReceivableAmount, 3000);
    assert.equal(revRes.body.data.status, 'PARTIALLY_ACCEPTED');
    assert.equal(revRes.body.data.paymentStatus, 'PARTIALLY_PAID');

    // Verify original cash entry marked REVERSED & compensating OUTFLOW inserted (never deleted!)
    const cashRows = await tenantA.tenantDb.query(
      `SELECT entry_type, direction, amount, status, reversed_entry_id
       FROM dairy_cash_bank_entries
       WHERE reference_id = $1 AND organization_id = $2
       ORDER BY occurred_at ASC;`,
      [dispatchId, tenantA.orgId]
    );
    assert.equal(cashRows.rows.filter((r) => r.direction === 'INFLOW').length, 2);
    assert.equal(cashRows.rows.filter((r) => r.direction === 'OUTFLOW' && r.entry_type === 'BULK_DISPATCH_SETTLEMENT_REVERSAL').length, 1);

    // 4f. Buyer Ledger & Soft Deactivation
    const ledgerRes = await api
      .get(`/api/v1/sales/bulk-buyers/${buyerId}/ledger`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`);
    assert.equal(ledgerRes.status, 200, JSON.stringify(ledgerRes.body));
    assert.equal(ledgerRes.body.data.summary.outstandingReceivableAmount, 3000);

    const deactRes = await api
      .post(`/api/v1/sales/bulk-buyers/${buyerId}/deactivate`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({ isActive: false, reason: 'Contract paused for audit' });
    assert.equal(deactRes.status, 200);
    assert.equal(deactRes.body.data.isActive, false);

    // New dispatch to deactivated buyer blocked, historical ledger intact
    const blockedDisp = await api
      .post('/api/v1/sales/bulk-dispatch')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p2a-disp-deact-fail',
        centerId: tenantA.centerAId,
        buyerId,
        milkCategory: 'MIXED',
        dispatchedQuantityLiters: 50,
        ratePerLiter: 55,
      });
    assert.equal(blockedDisp.status, 400);
    assert.equal(blockedDisp.body.error.code, 'INVALID_DISPATCH');

    // Cancelled unsettled dispatch test (create active buyer -> dispatch -> cancel)
    const buyer2 = await api
      .post('/api/v1/sales/bulk-buyers')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({ name: 'Sahyadri Bulk Buyer 2', buyerType: 'MILK_UNION', defaultCowRate: 50 });
    assert.equal(buyer2.status, 201);
    const dispCancelTarget = await api
      .post('/api/v1/sales/bulk-dispatch')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p2a-disp-cancel-target',
        centerId: tenantA.centerAId,
        buyerId: buyer2.body.data.id,
        milkCategory: 'COW',
        dispatchedQuantityLiters: 40,
      });
    assert.equal(dispCancelTarget.status, 201);
    const dispCancelled = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispCancelTarget.body.data.id}/cancel`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({ reason: 'Tanker breakdown before loading' });
    assert.equal(dispCancelled.status, 200);
    assert.equal(dispCancelled.body.data.status, 'CANCELLED');

    const settleCancelled = await api
      .post(`/api/v1/sales/bulk-dispatch/${dispCancelTarget.body.data.id}/settle`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        amount: 100,
        paymentChannel: 'CASH',
        paymentReference: 'FAIL-CANCEL',
        idempotencyKey: 'p2a-settle-cancel-fail',
      });
    assert.equal(settleCancelled.status, 409);
    assert.equal(settleCancelled.body.error.code, 'DISPATCH_NOT_ACCEPTED');
  });

  it('5. Cross-Tenant Access Denial, Center Isolation & Platform Role Prohibition', async () => {
    // 5a. Platform role SUPER_ADMIN strictly blocked with 403 CROSS_TENANT_ACCESS_DENIED
    const platRetail = await api
      .get('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${platformAdminToken}`);
    assert.equal(platRetail.status, 403);
    assert.equal(platRetail.body.error.code, 'CROSS_TENANT_ACCESS_DENIED');

    // 5b. Cross-org header spoofing blocked with 403
    const spoofed = await api
      .get('/api/v1/sales/bulk-buyers')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .set('x-dairy-tenant-id', tenantB.orgId);
    assert.equal(spoofed.status, 403);
    assert.equal(spoofed.body.error.code, 'CROSS_TENANT_ACCESS_DENIED');

    // 5c. Tenant B cannot use Tenant A buyer or center, nor read Tenant A dispatch
    const buyersA = await api
      .get('/api/v1/sales/bulk-buyers')
      .set('Authorization', `Bearer ${tenantA.adminToken}`);
    const buyerAId = buyersA.body.data[0].id;

    const crossDisp = await api
      .post('/api/v1/sales/bulk-dispatch')
      .set('Authorization', `Bearer ${tenantB.adminToken}`)
      .send({
        idempotencyKey: 'p2a-cross-tenant-disp-fail',
        centerId: tenantB.centerAId,
        buyerId: buyerAId,
        milkCategory: 'COW',
        dispatchedQuantityLiters: 25,
        ratePerLiter: 50,
      });
    assert.ok(crossDisp.status === 403 || crossDisp.status === 404);

    // 5d. Tenant B cannot see Tenant A bulk buyers or dispatches
    const listB = await api
      .get('/api/v1/sales/bulk-buyers')
      .set('Authorization', `Bearer ${tenantB.adminToken}`);
    assert.equal(listB.status, 200);
    assert.equal(listB.body.data.length, 0);

    // 5e. Tenant A using farmer from Tenant B in retail sale is rejected
    const crossCustSale = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        idempotencyKey: 'p2a-cross-cust-fail',
        centerId: tenantA.centerAId,
        customerId: farmerB1.customerId,
        milkCategory: 'COW',
        quantityLiters: 2,
        paymentMode: 'CREDIT_LEDGER',
      });
    assert.ok(crossCustSale.status === 403 || crossCustSale.status === 404);

    // 5f. Center-scoped operator assigned to centerA cannot post sale for centerB
    const crossCenterSale = await api
      .post('/api/v1/sales/retail')
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({
        idempotencyKey: 'p2a-cross-center-op-fail',
        centerId: tenantA.centerBId,
        milkCategory: 'COW',
        quantityLiters: 2,
        paymentMode: 'CASH',
      });
    assert.equal(crossCenterSale.status, 403);
    assert.equal(crossCenterSale.body.error.code, 'CROSS_TENANT_ACCESS_DENIED');
  });
});
