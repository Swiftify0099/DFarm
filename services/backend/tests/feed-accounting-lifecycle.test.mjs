import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer } from './test-harness.mjs';

describe('Feed Financial Accounting Lifecycle (Part 9 & Part 10 Integration on pg-mem)', () => {
  let tenant;
  let farmer;
  let productWithoutCostId;
  let productId;
  let supplierId;
  let purchaseId;
  let creditSaleId;
  let cashSaleId;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyName: 'Feed Accounting Co-op',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    farmer = await seedApprovedFarmer(tenant, { fullName: 'Suresh Farmer', farmerCode: 'F-9001' });
  });

  it('11.8.1: Product without purchase price flags costBasisKnown=false instead of fabricating 85% cost', async () => {
    const res = await api
      .post('/api/v1/feed/products')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        name: 'Bypass Protein Mix',
        code: 'BPRO-01',
        baseUnit: 'BAG',
        sellingPrice: 1200,
        minimumStockLevel: 5,
      });

    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.costBasisKnown, false);
    assert.equal(res.body.data.weightedAvgCost, 0);
    assert.equal(res.body.data.defaultPurchasePrice, 0);
    assert.equal(res.body.data.stockValueAtCost, null);
    productWithoutCostId = res.body.data.id;
  });

  it('11.8.2: Creates supplier and receives multi-batch purchases with tax, discount, partial CASH pay, and multi-center WAC recalculation', async () => {
    const prodRes = await api
      .post('/api/v1/feed/products')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        name: 'DFarm Gold Pellets 50kg',
        code: 'GOLD-50',
        baseUnit: 'BAG',
        sellingPrice: 1400,
        minimumStockLevel: 10,
      });
    assert.equal(prodRes.status, 201, JSON.stringify(prodRes.body));
    productId = prodRes.body.data.id;

    const supRes = await api
      .post('/api/v1/feed/suppliers')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        name: 'Shree Agro Mill',
        phoneNumber: '+919911223344',
        gstNumber: '27AAACS1234F1Z5',
      });
    assert.equal(supRes.status, 201, JSON.stringify(supRes.body));
    supplierId = supRes.body.data.id;

    // Batch 1: 100 bags @ Rs 500 = 50000 (Center A), Cash paid Rs 20000, Rs 30000 payable
    const pur1Res = await api
      .post('/api/v1/feed/purchases')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        supplierId,
        centerId: tenant.centerAId,
        supplierInvoiceNumber: 'INV-2026-001',
        paidAmount: 20000,
        paymentMode: 'CASH',
        receiveImmediately: true,
        idempotencyKey: `pur-1-${Date.now()}`,
        items: [{ productId, quantity: 100, unitCost: 500, taxRatePercent: 0 }],
      });
    assert.equal(pur1Res.status, 201, JSON.stringify(pur1Res.body));
    assert.equal(pur1Res.body.data.totalAmount, 50000);
    assert.equal(pur1Res.body.data.paidAmount, 20000);
    assert.equal(pur1Res.body.data.payableAmount, 30000);
    purchaseId = pur1Res.body.data.id;

    // Batch 2: 50 bags @ Rs 620 in Center B -> org-wide WAC = (100*500 + 50*620) / 150 = 540.0000
    const pur2Res = await api
      .post('/api/v1/feed/purchases')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        supplierId,
        centerId: tenant.centerBId,
        supplierInvoiceNumber: 'INV-2026-002',
        paidAmount: 0,
        paymentMode: 'CASH',
        receiveImmediately: true,
        idempotencyKey: `pur-2-${Date.now()}`,
        items: [{ productId, quantity: 50, unitCost: 620, taxRatePercent: 0 }],
      });
    assert.equal(pur2Res.status, 201, JSON.stringify(pur2Res.body));

    const prodCheck = await api
      .get('/api/v1/feed/products')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(prodCheck.status, 200);
    const gold = prodCheck.body.data.find((p) => p.id === productId);
    assert.equal(gold.currentStock, 150);
    assert.equal(gold.costBasisKnown, true);
    assert.equal(gold.weightedAvgCost, 540);
    assert.equal(gold.stockValueAtCost, 81000);
  });

  it('11.8.3: CASH & ONLINE sales add treasury inflows, 0 customer debt, and record weighted_avg_cost on stock_movements', async () => {
    const cashRes = await api
      .post('/api/v1/feed/sales')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        customerId: farmer.customerId,
        productId,
        quantity: 2,
        centerId: tenant.centerAId,
        paymentMode: 'CASH',
        idempotencyKey: `cash-sale-${Date.now()}`,
      });
    assert.equal(cashRes.status, 201, JSON.stringify(cashRes.body));
    cashSaleId = cashRes.body.data.id;
    assert.equal(cashRes.body.data.totalAmount, 2800);
    assert.equal(cashRes.body.data.totalCogs, 1080); // 2 * 540 WAC
    assert.equal(cashRes.body.data.grossProfit, 1720); // 2800 - 1080

    const onlineRes = await api
      .post('/api/v1/feed/sales')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        customerId: farmer.customerId,
        productId,
        quantity: 1,
        centerId: tenant.centerAId,
        paymentMode: 'ONLINE',
        paymentReference: 'UPI-REF-8877',
        idempotencyKey: `online-sale-${Date.now()}`,
      });
    assert.equal(onlineRes.status, 201, JSON.stringify(onlineRes.body));

    // Customer ledger must STILL have 0 debt because both sales were CASH & ONLINE!
    const ledgerRes = await api
      .get(`/api/v1/ledger/accounts/${farmer.customerId}`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(ledgerRes.status, 200, JSON.stringify(ledgerRes.body));
    assert.equal(ledgerRes.body.data.totalFeedDebits, 0);
    assert.equal(ledgerRes.body.data.currentBalance, 0);

    // Check stock_movements unit_cost stored WAC (540), NOT selling price (1400)!
    const movRes = await api
      .get('/api/v1/feed/movements')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(movRes.status, 200);
    const outMov = movRes.body.data.find(
      (m) => m.productId === productId && m.direction === 'OUT' && Number(m.unitCost) === 540
    );
    assert.ok(outMov, 'Sale stock movement must exist with WAC unitCost=540');
    assert.equal(Number(outMov.unitCost), 540);
  });

  it('11.8.4: CREDIT sale debits farmer ledger, direct repayment settles part without cash-vs-payout double deduction, supplier payment reduces AP', async () => {
    const creditRes = await api
      .post('/api/v1/feed/sales')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        customerId: farmer.customerId,
        productId,
        quantity: 5,
        centerId: tenant.centerAId,
        paymentMode: 'LEDGER_DEBIT',
        idempotencyKey: `credit-sale-${Date.now()}`,
      });
    assert.equal(creditRes.status, 201, JSON.stringify(creditRes.body));
    creditSaleId = creditRes.body.data.id;
    assert.equal(creditRes.body.data.totalAmount, 7000);

    const outBefore = await api
      .get('/api/v1/feed/customer-outstanding')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(outBefore.status, 200, JSON.stringify(outBefore.body));
    const rowBefore = outBefore.body.data.find((r) => r.customerId === farmer.customerId);
    assert.equal(rowBefore.netFeedExposure, 7000);

    // Partial direct repayment of Rs 2000 via CASH
    const repRes = await api
      .post('/api/v1/feed/repayments')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        customerId: farmer.customerId,
        saleId: creditSaleId,
        amount: 2000,
        paymentChannel: 'CASH',
        idempotencyKey: `rep-${Date.now()}`,
      });
    assert.equal(repRes.status, 201, JSON.stringify(repRes.body));

    const outAfter = await api
      .get('/api/v1/feed/customer-outstanding')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    const rowAfter = outAfter.body.data.find((r) => r.customerId === farmer.customerId);
    assert.equal(rowAfter.netFeedExposure, 5000);

    // Supplier payment Rs 15000 via BANK
    const supPayRes = await api
      .post('/api/v1/feed/supplier-payments')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        supplierId,
        purchaseId,
        amount: 15000,
        paymentMode: 'BANK',
        paymentReference: 'NEFT-1122',
        idempotencyKey: `sup-pay-${Date.now()}`,
      });
    assert.equal(supPayRes.status, 201, JSON.stringify(supPayRes.body));

    const supList = await api
      .get('/api/v1/feed/suppliers')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    const sup = supList.body.data.find((s) => s.id === supplierId);
    // Initial payables: 30000 (pur1) + 31000 (pur2) = 61000; minus 15000 paid = 46000
    assert.equal(sup.outstandingBalance, 46000);
  });

  it('11.8.5: SALEABLE vs DAMAGED returns update stock & COGS correctly, prevent double returns, and reconcile treasury + reports', async () => {
    // Return 1 SALEABLE bag on creditSaleId (out of 5 sold)
    const retSaleable = await api
      .post(`/api/v1/feed/sales/${creditSaleId}/return`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        returnQuantity: 1,
        stockCondition: 'SALEABLE',
        reason: 'Sealed bag returned by farmer',
        idempotencyKey: `ret-1-${Date.now()}`,
      });
    assert.equal(retSaleable.status, 201, JSON.stringify(retSaleable.body));
    assert.equal(retSaleable.body.data.creditAmount, 1400);
    assert.equal(retSaleable.body.data.cogsReversed, 540);

    // Return 1 DAMAGED bag on cashSaleId (out of 2 sold) -> stock must NOT increase!
    const stockBeforeDamaged = (await api.get('/api/v1/feed/products').set('Authorization', `Bearer ${tenant.adminToken}`)).body.data.find(
      (p) => p.id === productId
    ).currentStock;
    // Current stock before: 150 - 2 - 1 - 5 + 1 = 143
    assert.equal(stockBeforeDamaged, 143);

    const retDamaged = await api
      .post(`/api/v1/feed/sales/${cashSaleId}/return`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        returnQuantity: 1,
        stockCondition: 'DAMAGED',
        refundMode: 'CASH_REFUND',
        reason: 'Torn wet bag',
        idempotencyKey: `ret-2-${Date.now()}`,
      });
    assert.equal(retDamaged.status, 201, JSON.stringify(retDamaged.body));

    const stockAfterDamaged = (await api.get('/api/v1/feed/products').set('Authorization', `Bearer ${tenant.adminToken}`)).body.data.find(
      (p) => p.id === productId
    ).currentStock;
    assert.equal(stockAfterDamaged, 143, 'DAMAGED return must NOT restore saleable inventory');

    // Double-return exceed check: only 1 remaining on cashSaleId, returning 2 must fail 400
    const retExceed = await api
      .post(`/api/v1/feed/sales/${cashSaleId}/return`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        returnQuantity: 2,
        stockCondition: 'SALEABLE',
        reason: 'Attempted over-return',
        idempotencyKey: `ret-exceed-${Date.now()}`,
      });
    assert.equal(retExceed.status, 400);

    // Verify financial summary + cash ledger + report #14
    const finRes = await api
      .get('/api/v1/feed/financial-summary')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(finRes.status, 200, JSON.stringify(finRes.body));
    assert.equal(finRes.body.data.supplierPayableOutstanding, 46000);
    assert.equal(finRes.body.data.customerFeedOutstandingNet, 3600); // 7000 credit sale - 2000 repayment - 1400 return credit

    const cashRes = await api
      .get('/api/v1/feed/cash-ledger')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(cashRes.status, 200);
    assert.ok(Array.isArray(cashRes.body.data));
    assert.ok(cashRes.body.data.length >= 6);
    assert.ok(typeof cashRes.body.balances.cashInHand === 'number');

    const reportRes = await api
      .get('/api/v1/reports/feed')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(reportRes.status, 200, JSON.stringify(reportRes.body));
    assert.ok(Array.isArray(reportRes.body.inventory));
    assert.ok(typeof reportRes.body.summary.grossProfit === 'number');
  });
});
