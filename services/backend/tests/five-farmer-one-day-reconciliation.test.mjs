import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';

const { BillingService } = await import('../dist/modules/billing/billing.service.js');
const { SettlementCalculationService } = await import('../dist/modules/payments/settlement-calculation.service.js');
const { batchService } = await import('../dist/modules/payments/batch.service.js');
const { payoutService } = await import('../dist/modules/payments/payout.service.js');
const { CanonicalFarmerAccountingService } = await import('../dist/modules/billing/canonical-accounting.service.js');
const { advanceService } = await import('../dist/application/services/AdvanceService.js');
const { encryptBeneficiaryBankAccount } = await import('../dist/modules/payments/beneficiary-bank-account.js');

const TRIAL_DATE = '2027-01-01';
const NEXT_DAY = '2027-01-02';
const PREV_DAY = '2026-12-31';
const DAIRY_TZ = 'Asia/Kolkata';

const toPaise = (val) => Math.round((Number(val || 0) + Math.sign(Number(val || 0)) * Number.EPSILON) * 100);
const fromPaise = (p) => Math.trunc(p) / 100;

let phoneSeq = 810000;
function nextMobile() {
  phoneSeq += 1;
  return `+9193${String(phoneSeq).padStart(8, '0').slice(-8)}`;
}

async function seedStaff(tenant, { role, centerId = tenant.centerAId, assignCenter = true, organizationId = tenant.orgId }) {
  const userId = crypto.randomUUID();
  const phone = nextMobile();
  const username = `qa-${role.toLowerCase()}-${userId.slice(0, 8)}`;
  const email = `${username}@dfarm-qa.local`;

  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, mobile_number, normalized_mobile_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $6, $6, $7, $7, 'ACTIVE', NOW(), NOW());`,
    [userId, organizationId, username, `QA ${role}`, email, phone, role]
  );

  if (organizationId === tenant.orgId) {
    await tenant.tenantDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7, 'ACTIVE', NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [userId, tenant.orgId, username, `QA ${role}`, email, phone, role]
    );
  }

  if (assignCenter && centerId && organizationId) {
    await tenant.controlDb.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
       VALUES ($1, $2, $3, TRUE, NOW())
       ON CONFLICT (user_id, center_id) DO NOTHING;`,
      [crypto.randomUUID(), userId, centerId]
    );
    if (organizationId === tenant.orgId) {
      await tenant.tenantDb.query(
        `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
         VALUES ($1, $2, $3, TRUE, NOW())
         ON CONFLICT (user_id, center_id) DO NOTHING;`,
        [crypto.randomUUID(), userId, centerId]
      );
    }
  }

  const token = tokenService.signToken({
    userId,
    organizationId,
    centerId,
    centerIds: assignCenter && centerId ? [centerId] : [],
    role,
    actorType: 'STAFF',
    fullName: `QA ${role}`,
    phoneNumber: phone,
  });

  const auth = {
    userId,
    organizationId,
    centerId,
    centerIds: assignCenter && centerId ? [centerId] : [],
    role,
    actorType: 'STAFF',
    authUser: { id: userId, email, phone },
  };

  return { userId, role, centerId, token, auth };
}

async function seedVerifiedBankDetails(tenant, farmer, accountNum, fullName) {
  const { encryptedAccount, mask } = encryptBeneficiaryBankAccount(accountNum, fullName);
  await tenant.tenantDb.query(
    `UPDATE customers
     SET bank_name = 'Union Bank of India',
         bank_account_number = $1,
         bank_account_mask = $2,
         bank_ifsc_code = 'UBIN0531015',
         bank_account_holder_name = $3,
         bank_verification_status = 'VERIFIED',
         beneficiary_status = 'ACTIVE',
         updated_at = NOW()
     WHERE id = $4;`,
    [encryptedAccount, mask, fullName, farmer.customerId]
  );
}

async function ensureRateChartAndShift(tenant, centerId = tenant.centerAId) {
  const chartId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active, created_at)
     VALUES ($1, $2, $3, 'QA Rate Chart', 'COW', 'GRID', TRUE, NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [chartId, tenant.orgId, centerId]
  );
  await tenant.tenantDb.query(
    `INSERT INTO rate_chart_versions (id, rate_chart_id, version_number, effective_from, is_approved, status, approved_by, approved_at, created_at)
     VALUES ($1, $2, 1, '2020-01-01T00:00:00Z', TRUE, 'PUBLISHED', $3, NOW(), NOW());`,
    [versionId, chartId, tenant.adminId]
  );
  const morningShift = await tenant.tenantDb.query(
    `INSERT INTO collection_shifts (center_id, shift_type, start_time, end_time, grace_period_minutes, is_active)
     VALUES ($1, 'MORNING', '05:00:00'::time, '13:00:00'::time, 30, TRUE)
     ON CONFLICT (center_id, shift_type) DO UPDATE SET is_active = TRUE
     RETURNING id;`,
    [centerId]
  );
  const eveningShift = await tenant.tenantDb.query(
    `INSERT INTO collection_shifts (center_id, shift_type, start_time, end_time, grace_period_minutes, is_active)
     VALUES ($1, 'EVENING', '15:00:00'::time, '22:00:00'::time, 30, TRUE)
     ON CONFLICT (center_id, shift_type) DO UPDATE SET is_active = TRUE
     RETURNING id;`,
    [centerId]
  );
  return { versionId, morningShiftId: morningShift.rows[0].id, eveningShiftId: eveningShift.rows[0].id };
}

async function postMilkCollection(tenant, farmer, meta, {
  businessDate = TRIAL_DATE,
  shiftType = 'MORNING',
  milkCategory = 'COW',
  netWeight = 20,
  measurementUnit = 'KG',
  fat = 4.5,
  snf = 8.6,
  clr = 28.0,
  rate = 50,
  status = 'COMPLETED',
  createdAtIso = `${businessDate}T02:30:00.000Z`,
  postLedgerCredit = true,
  centerId = tenant.centerAId,
} = {}) {
  const intakeSessionId = crypto.randomUUID();
  const shiftId = shiftType === 'EVENING' ? meta.eveningShiftId : meta.morningShiftId;
  await tenant.tenantDb.query(
    `INSERT INTO collection_sessions (
       id, center_id, customer_id, business_date, shift_id, shift_type,
       selected_milk_category, identification_method, session_state,
       intake_sequence_uuid, started_at, completed_at, operator_id, device_id
     ) VALUES (
       $1, $2, $3, $4, $5, $6,
       $7, 'SUPERVISOR_MANUAL', 'COMPLETED',
       gen_random_uuid(), $8, $8, $9, 'KIOSK-QA-01'
     );`,
    [intakeSessionId, centerId, farmer.customerId, businessDate, shiftId, shiftType, milkCategory, createdAtIso, tenant.operatorId]
  );
  const kioskSessionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO kiosk_shift_sessions (
       id, session_code, organization_id, center_id, business_date, shift, status, opening_operator_id, device_identifier
     ) VALUES ($1, $2, $3, $4, $5, $6, 'CLOSED', $7, 'KIOSK-QA-01');`,
    [kioskSessionId, `QA-${crypto.randomBytes(3).toString('hex').toUpperCase()}`, tenant.orgId, centerId, businessDate, shiftType, tenant.operatorId]
  );

  const totalPaise = toPaise(netWeight * rate);
  const totalAmount = fromPaise(totalPaise);
  const collId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO milk_collections (
       id, organization_id, center_id, session_id, kiosk_shift_session_id, customer_id,
       business_date, shift_type, milk_category, net_weight, volume_liters, measurement_unit,
       fat_percentage, snf_percentage, clr_density, applied_rate_per_unit,
       total_amount, rate_chart_version_id,
       client_intake_uuid, idempotency_key, transaction_status, created_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6,
       $7, $8, $9, $10, $10, $11,
       $12, $13, $14, $15,
       $16, $17,
       $1, $18, $19, $20
     );`,
    [
      collId, tenant.orgId, centerId, intakeSessionId, kioskSessionId, farmer.customerId,
      businessDate, shiftType, milkCategory, netWeight, measurementUnit,
      fat, snf, clr, rate,
      totalAmount, meta.versionId,
      `COLL-${collId}`, status, createdAtIso,
    ]
  );

  if (postLedgerCredit && status !== 'CANCELLED' && status !== 'REJECTED') {
    await postLedgerTxn(tenant, farmer, {
      transactionType: 'MILK_COLLECTION_CREDIT',
      direction: 'CREDIT',
      amount: totalAmount,
      referenceEntity: 'MILK_COLLECTION',
      referenceId: collId,
      description: `${milkCategory} milk collection ${businessDate} ${shiftType}`,
      createdAtIso,
      centerId,
    });
  }

  return { collId, totalAmount, totalPaise };
}

async function postLedgerTxn(tenant, farmer, {
  transactionType,
  direction,
  amount,
  referenceEntity = 'MANUAL_ADJUSTMENT',
  referenceId = crypto.randomUUID(),
  description = transactionType,
  createdAtIso = `${TRIAL_DATE}T05:30:00.000Z`,
  idempotencyKey = `QA-TX-${crypto.randomUUID()}`,
  centerId = tenant.centerAId,
  createdBy = tenant.adminId,
}) {
  const acctRes = await tenant.tenantDb.query(
    `SELECT id, current_balance FROM customer_ledger_accounts WHERE customer_id = $1 FOR UPDATE;`,
    [farmer.customerId]
  );
  const prevPaise = toPaise(acctRes.rows[0].current_balance || 0);
  const amtPaise = toPaise(amount);
  const nextPaise = direction === 'CREDIT' ? prevPaise + amtPaise : prevPaise - amtPaise;
  const nextBal = fromPaise(nextPaise);
  const txnId = crypto.randomUUID();

  await tenant.tenantDb.query(
    `UPDATE customer_ledger_accounts SET current_balance = $1, last_transaction_at = $2, updated_at = NOW() WHERE id = $3;`,
    [nextBal, createdAtIso, acctRes.rows[0].id]
  );
  await tenant.tenantDb.query(
    `INSERT INTO ledger_transactions (
       id, organization_id, center_id, customer_id, transaction_type,
       direction, amount, balance_after, reference_entity, reference_id,
       description, idempotency_key, created_by, created_at
     ) VALUES (
       $1, $2, $3, $4, $5,
       $6, $7, $8, $9, $10,
       $11, $12, $13, $14
     );`,
    [
      txnId, tenant.orgId, centerId, farmer.customerId, transactionType,
      direction, fromPaise(amtPaise), nextBal, referenceEntity, referenceId,
      description, idempotencyKey, createdBy, createdAtIso,
    ]
  );
  return { txnId, balanceAfter: nextBal, balanceAfterPaise: nextPaise };
}

async function seedFeedCatalogAndStock(tenant) {
  const prodRes = await api
    .post('/api/v1/feed/products')
    .set('Authorization', `Bearer ${tenant.adminToken}`)
    .send({
      name: 'QA Gold Feed Pellets',
      code: `QAGOLD-${crypto.randomBytes(2).toString('hex')}`,
      baseUnit: 'BAG',
      sellingPrice: 1400,
      minimumStockLevel: 5,
    });
  assert.equal(prodRes.status, 201, JSON.stringify(prodRes.body));
  const productId = prodRes.body.data.id;

  const supRes = await api
    .post('/api/v1/feed/suppliers')
    .set('Authorization', `Bearer ${tenant.adminToken}`)
    .send({ name: 'QA Agro Suppliers', phoneNumber: '+919911002233' });
  assert.equal(supRes.status, 201, JSON.stringify(supRes.body));

  const purRes = await api
    .post('/api/v1/feed/purchases')
    .set('Authorization', `Bearer ${tenant.adminToken}`)
    .send({
      supplierId: supRes.body.data.id,
      centerId: tenant.centerAId,
      supplierInvoiceNumber: `QA-INV-${Date.now()}`,
      paidAmount: 0,
      paymentMode: 'CASH',
      receiveImmediately: true,
      idempotencyKey: `qa-pur-${crypto.randomUUID()}`,
      items: [{ productId, quantity: 100, unitCost: 500, taxRatePercent: 0 }],
    });
  assert.equal(purRes.status, 201, JSON.stringify(purRes.body));
  return { productId, supplierId: supRes.body.data.id };
}

// =============================================================================
// SUITE 1: FIVE-FARMER ONE-DAY GOLDEN FINANCIAL RECONCILIATION (2027-01-01)
// =============================================================================
describe('Five-Farmer One-Day Golden Financial Reconciliation (2027-01-01 IST)', () => {
  let tenant;
  let otherTenant;
  let owner;
  let checker;
  let accountant;
  let centerManagerA;
  let centerManagerB;
  let rateMeta;
  let farmers = [];
  let expectedMap = {};
  let dailyPeriod;
  let createdBatch;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({ dairyName: 'QA Five-Farmer Trial Dairy', adminRole: 'DAIRY_ADMIN' });
    otherTenant = await seedIsolatedDairyTenant({ dairyName: 'QA External Dairy B', adminRole: 'DAIRY_ADMIN' });
    await tenant.tenantDb.query(`UPDATE organizations SET timezone = $1 WHERE id = $2;`, [DAIRY_TZ, tenant.orgId]);
    await tenant.controlDb.query(`UPDATE organizations SET timezone = $1 WHERE id = $2;`, [DAIRY_TZ, tenant.orgId]);

    owner = await seedStaff(tenant, { role: 'DAIRY_OWNER' });
    checker = await seedStaff(tenant, { role: 'DAIRY_ADMIN' });
    accountant = await seedStaff(tenant, { role: 'ACCOUNTANT' });
    centerManagerA = await seedStaff(tenant, { role: 'CENTER_MANAGER', centerId: tenant.centerAId });
    centerManagerB = await seedStaff(tenant, { role: 'CENTER_MANAGER', centerId: tenant.centerBId });
    rateMeta = await ensureRateChartAndShift(tenant);

    // Seed exactly five synthetic QA farmers in same dairy & same center
    const defs = [
      { code: 'QA-FARMER-001', name: 'QA Farmer One', acct: '100020003001' },
      { code: 'QA-FARMER-002', name: 'QA Farmer Two', acct: '100020003002' },
      { code: 'QA-FARMER-003', name: 'QA Farmer Three', acct: '100020003003' },
      { code: 'QA-FARMER-004', name: 'QA Farmer Four', acct: '100020003004' },
      { code: 'QA-FARMER-005', name: 'QA Farmer Five', acct: '100020003005' },
    ];
    for (const d of defs) {
      const f = await seedApprovedFarmer(tenant, {
        farmerCode: d.code,
        fullName: d.name,
        centerId: tenant.centerAId,
      });
      await seedVerifiedBankDetails(tenant, f, d.acct, d.name);
      farmers.push(f);
    }

    const [f1, f2, f3, f4, f5] = farmers;

    // --- QA-FARMER-001: Milk + Feed credit purchase, no advance, no prior payout ---
    // Milk: 40 KG COW @ 50 = 2000.00 + 10 KG BUFFALO @ 65 = 650.00 => 2650.00 (265000p)
    // Feed credit: 1400.00 (140000p)
    // Expected Closing = 1250.00 (125000p), Net Payable = 1250.00
    await postMilkCollection(tenant, f1, rateMeta, { businessDate: TRIAL_DATE, shiftType: 'MORNING', milkCategory: 'COW', netWeight: 40, rate: 50, fat: 4.5, snf: 8.6, clr: 28.0 });
    await postMilkCollection(tenant, f1, rateMeta, { businessDate: TRIAL_DATE, shiftType: 'EVENING', milkCategory: 'BUFFALO', netWeight: 10, rate: 65, fat: 7.0, snf: 9.2, clr: 31.0 });
    await postLedgerTxn(tenant, f1, { transactionType: 'FEED_PURCHASE_DEBIT', direction: 'DEBIT', amount: 1400, referenceEntity: 'FEED_SALE', description: 'Feed credit 1 bag GOLD-50' });

    // --- QA-FARMER-002: Milk + Feed credit (7000) + Feed repayment (2000) + Feed return (1400) => net feed 3600 ---
    // Milk: 100 KG COW @ 50 = 5000.00 (500000p)
    // Expected Closing = 5000 - 7000 + 2000 + 1400 = 1400.00 (140000p)
    await postMilkCollection(tenant, f2, rateMeta, { businessDate: TRIAL_DATE, shiftType: 'MORNING', milkCategory: 'COW', netWeight: 100, rate: 50 });
    await postLedgerTxn(tenant, f2, { transactionType: 'FEED_PURCHASE_DEBIT', direction: 'DEBIT', amount: 7000, referenceEntity: 'FEED_SALE', description: 'Feed credit 5 bags' });
    await postLedgerTxn(tenant, f2, { transactionType: 'FEED_REPAYMENT_CREDIT', direction: 'CREDIT', amount: 2000, referenceEntity: 'FEED_REPAYMENT', description: 'Direct cash repayment against feed' });
    await postLedgerTxn(tenant, f2, { transactionType: 'FEED_RETURN_CREDIT', direction: 'CREDIT', amount: 1400, referenceEntity: 'FEED_RETURN', description: 'Returned 1 sealed bag for ledger credit' });

    // --- QA-FARMER-003: Milk (3000) + New INSTALLMENT_SCHEDULE advance (12000 / 12 monthly, first due 2027-01-01 = 1000) ---
    // At disbursement, ledger is NOT debited by 12000!
    // On bill generation for 2027-01-01, exactly 1 installment (1000) is deducted => Expected Closing = 2000.00 (200000p)
    await postMilkCollection(tenant, f3, rateMeta, { businessDate: TRIAL_DATE, shiftType: 'MORNING', milkCategory: 'COW', netWeight: 60, rate: 50 });
    const req3 = await api
      .post('/api/v1/ledger/advances/request')
      .set('Authorization', `Bearer ${f3.customerToken}`)
      .send({
        customerId: f3.customerId,
        requestedAmount: 12000,
        reason: 'Dairy shed equipment',
        recoveryType: 'INSTALLMENTS',
        accountingMode: 'INSTALLMENT_SCHEDULE',
        installmentCount: 12,
        firstDueDate: TRIAL_DATE,
        installmentFrequency: 'MONTHLY',
        idempotencyKey: 'QA-F3-ADV-REQ-1',
      });
    assert.equal(req3.status, 201, JSON.stringify(req3.body));
    const app3 = await api
      .post(`/api/v1/ledger/advances/${req3.body.data.id}/approve`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ approvedAmount: 12000 });
    assert.equal(app3.status, 200, JSON.stringify(app3.body));
    const disb3 = await api
      .post(`/api/v1/ledger/advances/${req3.body.data.id}/disburse`)
      .set('Authorization', `Bearer ${accountant.token}`)
      .send({ disbursementChannel: 'BANK_TRANSFER', paymentReference: 'NEFT-ADV-F3', idempotencyKey: 'QA-F3-ADV-DISB-1' });
    assert.equal(disb3.status, 200, JSON.stringify(disb3.body));
    assert.equal(disb3.body.data.accountingMode, 'INSTALLMENT_SCHEDULE');
    const bal3BeforeBill = await tenant.tenantDb.query(`SELECT current_balance FROM customer_ledger_accounts WHERE customer_id = $1;`, [f3.customerId]);
    assert.equal(Number(bal3BeforeBill.rows[0].current_balance), 3000, 'INSTALLMENT_SCHEDULE disbursement MUST NOT debit CUSTOMER_PAYABLE by full 12000');

    // Verify 12 installment rows sum exactly to ₹12,000.00
    const inst3Rows = await tenant.tenantDb.query(
      `SELECT installment_number, due_date, principal_amount, status FROM customer_advance_installments WHERE advance_id = $1 ORDER BY installment_number ASC;`,
      [req3.body.data.id]
    );
    assert.equal(inst3Rows.rows.length, 12);
    assert.equal(inst3Rows.rows.reduce((s, r) => s + toPaise(r.principal_amount), 0), 1200000);
    // Verify balanced advance_receivable_entries (DEBIT 12000 ADVANCE_RECEIVABLE, CREDIT 12000 CASH_BANK)
    const recEnt3 = await tenant.tenantDb.query(
      `SELECT account_type, entry_type, amount FROM advance_receivable_entries WHERE advance_id = $1;`,
      [req3.body.data.id]
    );
    assert.equal(recEnt3.rows.length, 2);
    assert.equal(recEnt3.rows.find((r) => r.entry_type === 'DEBIT').account_type, 'ADVANCE_RECEIVABLE');
    assert.equal(recEnt3.rows.find((r) => r.entry_type === 'CREDIT').account_type, 'CASH_BANK');

    // --- QA-FARMER-004: Opening negative (-200) + Milk (1000) + Feed credit (1400) => Closing -600, Net Payable 0, Due to Dairy 600 ---
    await postLedgerTxn(tenant, f4, {
      transactionType: 'LEDGER_ADJUSTMENT_DEBIT',
      direction: 'DEBIT',
      amount: 200,
      description: 'Prior day negative opening carry-forward',
      createdAtIso: `${PREV_DAY}T06:00:00.000Z`,
    });
    await postMilkCollection(tenant, f4, rateMeta, { businessDate: TRIAL_DATE, shiftType: 'MORNING', milkCategory: 'COW', netWeight: 20, rate: 50 });
    await postLedgerTxn(tenant, f4, { transactionType: 'FEED_PURCHASE_DEBIT', direction: 'DEBIT', amount: 1400, referenceEntity: 'FEED_SALE', description: 'Feed credit exceeding milk earnings' });

    // --- QA-FARMER-005: Milk (2500) + Previous SETTLED partial payout (900) + FAILED payout (300 excluded!) => Closing 1600 ---
    await postMilkCollection(tenant, f5, rateMeta, { businessDate: TRIAL_DATE, shiftType: 'MORNING', milkCategory: 'COW', netWeight: 50, rate: 50 });
    const f5PriorSettledId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO customer_payouts (
         id, organization_id, center_id, customer_id, direction, amount, currency,
         payment_method, status, reference_number, idempotency_key, created_by, approved_by, settled_at, created_at, updated_at
       ) VALUES (
         $1, $2, $3, $4, 'DAIRY_PAYS_CUSTOMER', 900.00, 'INR',
         'BANK_TRANSFER', 'APPROVED', 'PRIOR-UTR-F5-001', 'QA-F5-PRIOR-1', $5, $6, NULL, $7, $7
       );`,
      [f5PriorSettledId, tenant.orgId, tenant.centerAId, f5.customerId, accountant.userId, owner.userId, `${TRIAL_DATE}T04:00:00.000Z`]
    );
    await payoutService.confirmPayout(f5PriorSettledId, owner.auth, 'PRIOR-UTR-F5-001', `${TRIAL_DATE}T04:05:00.000Z`);
    // Also insert a FAILED payout that must NOT be deducted
    await tenant.tenantDb.query(
      `INSERT INTO customer_payouts (
         id, organization_id, center_id, customer_id, direction, amount, currency,
         payment_method, status, reference_number, idempotency_key, created_by, failure_reason, failed_at, created_at, updated_at
       ) VALUES (
         $1, $2, $3, $4, 'DAIRY_PAYS_CUSTOMER', 300.00, 'INR',
         'BANK_TRANSFER', 'FAILED', 'FAIL-UTR-F5-002', 'QA-F5-FAIL-1', $5, 'Invalid IFSC', $6, $6, $6
       );`,
      [crypto.randomUUID(), tenant.orgId, tenant.centerAId, f5.customerId, accountant.userId, `${TRIAL_DATE}T04:10:00.000Z`]
    );

    // Independent Golden Expected Fixture (pure integer paise arithmetic!)
    expectedMap = {
      'QA-FARMER-001': { openingP: 0, milkP: 265000, feedDebitP: 140000, feedRepayP: 0, feedReturnP: 0, advInstP: 0, otherCreditsP: 0, otherDebitsP: 0, priorPayoutP: 0, closingP: 125000, netPayableP: 125000, dueToDairyP: 0 },
      'QA-FARMER-002': { openingP: 0, milkP: 500000, feedDebitP: 700000, feedRepayP: 200000, feedReturnP: 140000, advInstP: 0, otherCreditsP: 0, otherDebitsP: 0, priorPayoutP: 0, closingP: 140000, netPayableP: 140000, dueToDairyP: 0 },
      'QA-FARMER-003': { openingP: 0, milkP: 300000, feedDebitP: 0, feedRepayP: 0, feedReturnP: 0, advInstP: 100000, otherCreditsP: 0, otherDebitsP: 0, priorPayoutP: 0, closingP: 200000, netPayableP: 200000, dueToDairyP: 0 },
      'QA-FARMER-004': { openingP: -20000, milkP: 100000, feedDebitP: 140000, feedRepayP: 0, feedReturnP: 0, advInstP: 0, otherCreditsP: 0, otherDebitsP: 0, priorPayoutP: 0, closingP: -60000, netPayableP: 0, dueToDairyP: 60000 },
      'QA-FARMER-005': { openingP: 0, milkP: 250000, feedDebitP: 0, feedRepayP: 0, feedReturnP: 0, advInstP: 0, otherCreditsP: 0, otherDebitsP: 0, priorPayoutP: 90000, closingP: 160000, netPayableP: 160000, dueToDairyP: 0 },
    };
  });

  it('1. Pre-bill SettlementPreview agrees 100% with independent expected paise across all 5 QA farmers & non-due date charges 0 installment', async () => {
    const preview = await SettlementCalculationService.calculateSettlement({
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      periodStart: TRIAL_DATE,
      periodEnd: TRIAL_DATE,
      customerIds: farmers.map((f) => f.customerId),
    });
    assert.equal(preview.totalFarmers, 5);
    assert.equal(preview.totalEligibleFarmers, 4); // Farmer 4 negative -> excluded

    for (const f of preview.farmers) {
      const exp = expectedMap[f.farmerCode];
      assert.ok(exp, `Unexpected farmer ${f.farmerCode}`);
      assert.equal(toPaise(f.openingBalance), exp.openingP, `${f.farmerCode} openingBalance`);
      assert.equal(toPaise(f.grossMilkAmount), exp.milkP, `${f.farmerCode} grossMilkAmount`);
      assert.equal(toPaise(f.feedPurchaseDebits), exp.feedDebitP, `${f.farmerCode} feedPurchaseDebits`);
      assert.equal(toPaise(f.feedRepaymentCredits), exp.feedRepayP, `${f.farmerCode} feedRepaymentCredits`);
      assert.equal(toPaise(f.feedReturnCredits), exp.feedReturnP, `${f.farmerCode} feedReturnCredits`);
      assert.equal(toPaise(f.advanceInstallmentDebits), exp.advInstP, `${f.farmerCode} advanceInstallmentDebits`);
      assert.equal(toPaise(f.alreadyPaidAmount), exp.priorPayoutP, `${f.farmerCode} alreadyPaidAmount`);
      assert.equal(toPaise(f.closingBalance), exp.closingP, `${f.farmerCode} closingBalance`);
      assert.equal(toPaise(f.netPayableAmount), exp.netPayableP, `${f.farmerCode} netPayableAmount`);
      assert.equal(toPaise(f.amountDueToDairy), exp.dueToDairyP, `${f.farmerCode} amountDueToDairy`);
      assert.equal(f.reconciliationErrors.length, 0, `${f.farmerCode} recon errors: ${JSON.stringify(f.reconciliationErrors)}`);
    }

    // Verify Farmer 3 on NON-DUE day (2027-01-02) has ₹0 advance installment due
    const nonDuePreview = await CanonicalFarmerAccountingService.calculateForFarmer(tenant.tenantDb, {
      organizationId: tenant.orgId,
      customerId: farmers[2].customerId,
      centerId: tenant.centerAId,
      periodStart: NEXT_DAY,
      periodEnd: NEXT_DAY,
      dairyTimezone: DAIRY_TZ,
    });
    assert.equal(nonDuePreview.advanceInstallmentDebitsPaise, 0, 'Monthly installment MUST NOT be charged on non-due day');
  });

  it('2. Creates DAILY billing period (owner only), generates bills for exactly 5 farmers, and proves 4-way parity (₹0.00 diff)', async () => {
    // Non-owner cannot create DAILY cycle period
    await assert.rejects(
      () =>
        BillingService.createPeriod(
          {
            centerId: tenant.centerAId,
            periodName: 'Unauthorized Daily',
            startDate: TRIAL_DATE,
            endDate: TRIAL_DATE,
            cycleType: 'DAILY',
          },
          accountant.auth
        ),
      /DAIRY_OWNER|approval/i
    );

    // Owner creates DAILY period
    dailyPeriod = await BillingService.createPeriod(
      {
        centerId: tenant.centerAId,
        periodName: 'Five-Farmer One-Day Trial 2027-01-01',
        startDate: TRIAL_DATE,
        endDate: TRIAL_DATE,
        cycleType: 'DAILY',
      },
      owner.auth
    );
    assert.equal(dailyPeriod.cycleType, 'DAILY');

    const genRes = await BillingService.generateBills(dailyPeriod.id, {}, accountant.auth);
    assert.equal(genRes.billsGenerated, 5);
    assert.equal(genRes.failedCount, 0);

    // Post-bill 4-way parity check per farmer
    const csvRows = [];
    for (const f of farmers) {
      const exp = expectedMap[f.farmerCode];

      // Source 1: monthly_bills
      const billRowRes = await tenant.tenantDb.query(
        `SELECT * FROM monthly_bills WHERE billing_period_id = $1 AND customer_id = $2 AND bill_status <> 'CANCELLED';`,
        [dailyPeriod.id, f.customerId]
      );
      assert.equal(billRowRes.rows.length, 1);
      const b = billRowRes.rows[0];
      assert.equal(toPaise(b.opening_balance), exp.openingP, `${f.farmerCode} bill opening`);
      assert.equal(toPaise(b.gross_milk_amount), exp.milkP, `${f.farmerCode} bill milk`);
      assert.equal(toPaise(b.feed_purchases_debit), exp.feedDebitP, `${f.farmerCode} bill feed debit`);
      assert.equal(toPaise(b.feed_repayment_credits), exp.feedRepayP, `${f.farmerCode} bill feed repay`);
      assert.equal(toPaise(b.feed_return_credits), exp.feedReturnP, `${f.farmerCode} bill feed return`);
      assert.equal(toPaise(b.advance_installment_debit), exp.advInstP, `${f.farmerCode} bill adv inst`);
      assert.equal(toPaise(b.settled_payouts_amount), exp.priorPayoutP, `${f.farmerCode} bill prior payout`);
      assert.equal(toPaise(b.closing_balance), exp.closingP, `${f.farmerCode} bill closing`);
      assert.equal(toPaise(b.net_payable_amount), exp.netPayableP, `${f.farmerCode} bill net payable`);
      assert.equal(toPaise(b.amount_due_to_dairy), exp.dueToDairyP, `${f.farmerCode} bill due to dairy`);

      // Source 2: customer_ledger_accounts
      const acctRes = await tenant.tenantDb.query(
        `SELECT current_balance FROM customer_ledger_accounts WHERE customer_id = $1;`,
        [f.customerId]
      );
      assert.equal(toPaise(acctRes.rows[0].current_balance), exp.closingP, `${f.farmerCode} ledger account balance`);

      // Source 3: Settlement Preview (post-bill — Farmer 3's installment is now POSTED, not double-counted!)
      const postPreview = await SettlementCalculationService.calculateSettlement({
        organizationId: tenant.orgId,
        centerId: tenant.centerAId,
        periodStart: TRIAL_DATE,
        periodEnd: TRIAL_DATE,
        customerIds: [f.customerId],
      });
      assert.equal(toPaise(postPreview.farmers[0].closingBalance), exp.closingP, `${f.farmerCode} post-bill preview closing`);
      assert.equal(toPaise(postPreview.farmers[0].advanceInstallmentDebits), exp.advInstP, `${f.farmerCode} post-bill preview adv inst not double-counted`);

      // Source 4: Customer App API GET /api/v1/bills (with real customerToken) + itemized items present!
      const appBillsRes = await api
        .get('/api/v1/bills')
        .set('Authorization', `Bearer ${f.customerToken}`);
      assert.equal(appBillsRes.status, 200, JSON.stringify(appBillsRes.body));
      const appBill = appBillsRes.body.data.find((x) => x.billId === b.id);
      assert.ok(appBill, `${f.farmerCode} bill visible in Customer App API`);
      assert.equal(toPaise(appBill.closingBalance), exp.closingP, `${f.farmerCode} Customer App closingBalance`);
      assert.equal(toPaise(appBill.netPayableAmount), exp.netPayableP, `${f.farmerCode} Customer App netPayable`);
      assert.equal(toPaise(appBill.amountDueToDairy), exp.dueToDairyP, `${f.farmerCode} Customer App amountDueToDairy`);
      assert.equal(toPaise(appBill.feedNetDebit), exp.feedDebitP - exp.feedRepayP - exp.feedReturnP, `${f.farmerCode} Customer App feedNetDebit`);
      assert.equal(toPaise(appBill.advanceInstallmentDebit), exp.advInstP, `${f.farmerCode} Customer App advInst`);
      assert.ok(Array.isArray(appBill.items) && appBill.items.length > 0, `${f.farmerCode} Customer App bill items must NOT be empty`);

      // Verify Customer App /ledger/accounts/:id matches
      const appLedRes = await api
        .get(`/api/v1/ledger/accounts/${f.customerId}`)
        .set('Authorization', `Bearer ${f.customerToken}`);
      assert.equal(appLedRes.status, 200);
      assert.equal(toPaise(appLedRes.body.data.currentBalance), exp.closingP, `${f.farmerCode} Customer App ledger balance`);

      csvRows.push({
        farmerCode: f.farmerCode,
        openingBalance: fromPaise(exp.openingP).toFixed(2),
        milkEarnings: fromPaise(exp.milkP).toFixed(2),
        feedDebit: fromPaise(exp.feedDebitP).toFixed(2),
        feedRepaymentCredit: fromPaise(exp.feedRepayP).toFixed(2),
        feedReturnCredit: fromPaise(exp.feedReturnP).toFixed(2),
        advanceInstallment: fromPaise(exp.advInstP).toFixed(2),
        otherCredits: fromPaise(exp.otherCreditsP).toFixed(2),
        otherDebits: fromPaise(exp.otherDebitsP).toFixed(2),
        previousSettledPayout: fromPaise(exp.priorPayoutP).toFixed(2),
        expectedClosingBalance: fromPaise(exp.closingP).toFixed(2),
        actualClosingBalance: Number(b.closing_balance).toFixed(2),
        expectedNetPayable: fromPaise(exp.netPayableP).toFixed(2),
        actualNetPayable: Number(b.net_payable_amount).toFixed(2),
        difference: fromPaise(toPaise(b.net_payable_amount) - exp.netPayableP).toFixed(2),
        status: 'PASS',
      });
    }

    // Farmer 3 advance outstanding dropped strictly from ₹12,000 -> ₹11,000
    const adv3After = await tenant.tenantDb.query(
      `SELECT outstanding_amount FROM customer_advances WHERE customer_id = $1;`,
      [farmers[2].customerId]
    );
    assert.equal(Number(adv3After.rows[0].outstanding_amount), 11000);

    // Emit machine-readable golden results for CSV/report generation
    console.log('FIVE_FARMER_GOLDEN_JSON=' + JSON.stringify(csvRows));
  });

  it('3. Re-running BillingService.generateBills() is idempotent (no duplicate installment or bill)', async () => {
    const gen2 = await BillingService.generateBills(dailyPeriod.id, {}, accountant.auth);
    assert.equal(gen2.failedCount, 0);
    const instRecovered = await tenant.tenantDb.query(
      `SELECT COUNT(*)::int AS c FROM customer_advance_installments WHERE customer_id = $1 AND status = 'RECOVERED';`,
      [farmers[2].customerId]
    );
    assert.equal(instRecovered.rows[0].c, 1);
    const adv3 = await tenant.tenantDb.query(
      `SELECT outstanding_amount FROM customer_advances WHERE customer_id = $1;`,
      [farmers[2].customerId]
    );
    assert.equal(Number(adv3.rows[0].outstanding_amount), 11000);
  });

  it('4. Payment batch creates exact bill allocations, excludes negative Farmer 4, enforces maker-checker, rejects duplicate UTR & settles bills atomically', async () => {
    // Reject cross-center customer in batch
    const otherCenterFarmer = await seedApprovedFarmer(tenant, { farmerCode: 'QA-CTR-B', fullName: 'Wrong Center', centerId: tenant.centerBId });
    await assert.rejects(
      () =>
        batchService.createBatch(
          {
            centerId: tenant.centerAId,
            billingPeriodStart: TRIAL_DATE,
            billingPeriodEnd: TRIAL_DATE,
            customerIds: [farmers[0].customerId, otherCenterFarmer.customerId],
            idempotencyKey: 'QA-BATCH-XCTR',
          },
          accountant.auth
        ),
      /center|CROSS_CENTER/i
    );

    // Reject cross-dairy customer in batch
    const extFarmer = await seedApprovedFarmer(otherTenant, { farmerCode: 'EXT-001', fullName: 'Other Dairy Farmer' });
    await assert.rejects(
      () =>
        batchService.createBatch(
          {
            centerId: tenant.centerAId,
            billingPeriodStart: TRIAL_DATE,
            billingPeriodEnd: TRIAL_DATE,
            customerIds: [farmers[0].customerId, extFarmer.customerId],
            idempotencyKey: 'QA-BATCH-XORG',
          },
          accountant.auth
        ),
      /not found|another dairy|CROSS_TENANT/i
    );

    // Create batch for all 5 QA farmers -> includes 4 eligible (6250.00 total), excludes QA-FARMER-004 with reason
    createdBatch = await batchService.createBatch(
      {
        centerId: tenant.centerAId,
        billingPeriodStart: TRIAL_DATE,
        billingPeriodEnd: TRIAL_DATE,
        customerIds: farmers.map((f) => f.customerId),
        idempotencyKey: 'QA-BATCH-5F-20270101',
      },
      accountant.auth
    );
    assert.equal(createdBatch.totalBeneficiaries, 4);
    assert.equal(toPaise(createdBatch.totalAmount), 125000 + 140000 + 200000 + 160000); // 625000p = ₹6,250.00
    assert.equal(createdBatch.excludedFarmers.length, 1);
    assert.equal(createdBatch.excludedFarmers[0].farmerCode, 'QA-FARMER-004');
    assert.match(createdBatch.excludedFarmers[0].reason, /Negative balance/i);

    // Verify payment_bill_allocations sum === batch totalAmount
    const pIds = createdBatch.beneficiaries.map((b) => b.payoutId);
    const pPlaceholders = pIds.map((_, idx) => `$${idx + 1}`).join(', ');
    const allocRes = await tenant.tenantDb.query(
      `SELECT pba.payout_id, pba.bill_id, pba.allocated_amount, mb.customer_id
       FROM payment_bill_allocations pba
       JOIN monthly_bills mb ON mb.id = pba.bill_id
       WHERE pba.payout_id IN (${pPlaceholders});`,
      pIds
    );
    assert.equal(allocRes.rows.length, 4, `Expected 4 allocations, got ${allocRes.rows.length}; batch=${JSON.stringify(createdBatch.beneficiaries.map((b) => ({ code: b.farmerCode, linked: b.linkedBillId, allocs: b.billAllocations })))}`);
    assert.equal(
      allocRes.rows.reduce((s, r) => s + toPaise(r.allocated_amount), 0),
      toPaise(createdBatch.totalAmount)
    );

    // Pending reservation blocks double-batching same payable!
    const postResvPreview = await SettlementCalculationService.calculateSettlement({
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      periodStart: TRIAL_DATE,
      periodEnd: TRIAL_DATE,
      customerIds: [farmers[0].customerId],
    });
    assert.equal(toPaise(postResvPreview.farmers[0].pendingReservedAmount), 125000);
    assert.equal(toPaise(postResvPreview.farmers[0].netPayableAmount), 0, 'Pending batch reservation must prevent double-batching');

    // Maker-checker: accountant cannot approve at all, and an authorized role cannot self-approve its own batch
    await assert.rejects(
      () => batchService.approveBatch(createdBatch.batchId, accountant.auth),
      /Only an authorized Dairy Admin, Owner, or Supervisor|Maker-Checker/i
    );

    // Independent checker approves & submits
    const app = await batchService.approveBatch(createdBatch.batchId, checker.auth);
    assert.equal(app.status, 'APPROVED');
    const sub = await batchService.submitBatch(createdBatch.batchId, accountant.auth);
    assert.equal(sub.status, 'SUBMITTED');

    // Reconcile mixed outcomes:
    //   Farmer 1 -> SETTLED full (1250.00) -> bill PAID, remaining 0
    //   Farmer 2 -> SETTLED full (1400.00)
    //   Farmer 3 -> FAILED (bank account issue) -> ledger untouched, bill UNPAID
    //   Farmer 5 -> SETTLED full (1600.00)
    const itemByCode = Object.fromEntries(createdBatch.beneficiaries.map((b) => [b.farmerCode, b]));
    const recon1 = await batchService.reconcileBatch(
      createdBatch.batchId,
      [
        { itemId: itemByCode['QA-FARMER-001'].itemId, status: 'SETTLED', beneficiaryReference: 'UTR-QA-001' },
        { itemId: itemByCode['QA-FARMER-002'].itemId, status: 'SETTLED', beneficiaryReference: 'UTR-QA-002' },
        { itemId: itemByCode['QA-FARMER-003'].itemId, status: 'FAILED', failureReason: 'Beneficiary bank timeout' },
        { itemId: itemByCode['QA-FARMER-005'].itemId, status: 'SETTLED', beneficiaryReference: 'UTR-QA-005' },
      ],
      accountant.auth
    );
    assert.equal(recon1.successfulCount, 3);
    assert.equal(recon1.failedCount, 1);

    // Duplicate reconciliation replay MUST be idempotent (no double ledger debit or double amount_paid)
    await batchService.reconcileBatch(
      createdBatch.batchId,
      [{ itemId: itemByCode['QA-FARMER-001'].itemId, status: 'SETTLED', beneficiaryReference: 'UTR-QA-001' }],
      accountant.auth
    );

    const b1 = (await tenant.tenantDb.query(`SELECT amount_paid, remaining_payable, payment_status FROM monthly_bills WHERE billing_period_id = $1 AND customer_id = $2;`, [dailyPeriod.id, farmers[0].customerId])).rows[0];
    assert.equal(toPaise(b1.amount_paid), 125000);
    assert.equal(toPaise(b1.remaining_payable), 0);
    assert.equal(b1.payment_status, 'PAID');

    const b3 = (await tenant.tenantDb.query(`SELECT amount_paid, remaining_payable, payment_status FROM monthly_bills WHERE billing_period_id = $1 AND customer_id = $2;`, [dailyPeriod.id, farmers[2].customerId])).rows[0];
    assert.equal(toPaise(b3.amount_paid), 0);
    assert.equal(toPaise(b3.remaining_payable), 200000);
    assert.equal(b3.payment_status, 'UNPAID');

    // Reversing Farmer 2's settled payout restores bill back to UNPAID & credits ledger exactly once!
    const rev2 = await payoutService.reversePayout(
      itemByCode['QA-FARMER-002'].payoutId,
      owner.auth,
      'Bank returned NEFT R03 closed account',
      'REV-QA-002-KEY'
    );
    assert.equal(rev2.status, 'REVERSED');
    const b2 = (await tenant.tenantDb.query(`SELECT amount_paid, remaining_payable, payment_status FROM monthly_bills WHERE billing_period_id = $1 AND customer_id = $2;`, [dailyPeriod.id, farmers[1].customerId])).rows[0];
    assert.equal(toPaise(b2.amount_paid), 0);
    assert.equal(toPaise(b2.remaining_payable), 140000);
    assert.equal(b2.payment_status, 'UNPAID');

    // Duplicate UTR across a DIFFERENT payout must be rejected
    const dupPayoutId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO customer_payouts (
         id, organization_id, center_id, customer_id, direction, amount, currency,
         payment_method, status, idempotency_key, created_by, approved_by, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, 'DAIRY_PAYS_CUSTOMER', 100.00, 'INR', 'BANK_TRANSFER', 'APPROVED', 'DUP-UTR-TEST', $5, $6, NOW(), NOW());`,
      [dupPayoutId, tenant.orgId, tenant.centerAId, farmers[2].customerId, accountant.userId, owner.userId]
    );
    await assert.rejects(
      () => payoutService.confirmPayout(dupPayoutId, owner.auth, 'UTR-QA-001', new Date().toISOString()),
      /Duplicate bank UTR|DUPLICATE_UTR_REFERENCE/i
    );

    // Partial payment on Farmer 3's bill keeps PARTIALLY_PAID & exact remaining payable
    const partialPayoutId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO customer_payouts (
         id, organization_id, center_id, customer_id, direction, amount, currency,
         payment_method, status, idempotency_key, linked_bill_id, created_by, approved_by, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, 'DAIRY_PAYS_CUSTOMER', 750.00, 'INR', 'BANK_TRANSFER', 'APPROVED', 'PARTIAL-F3-TEST', $7, $5, $6, NOW(), NOW());`,
      [partialPayoutId, tenant.orgId, tenant.centerAId, farmers[2].customerId, accountant.userId, owner.userId, (await tenant.tenantDb.query(`SELECT id FROM monthly_bills WHERE billing_period_id = $1 AND customer_id = $2;`, [dailyPeriod.id, farmers[2].customerId])).rows[0].id]
    );
    await payoutService.confirmPayout(partialPayoutId, owner.auth, 'UTR-PARTIAL-F3', new Date().toISOString());
    const b3Partial = (await tenant.tenantDb.query(`SELECT amount_paid, remaining_payable, payment_status FROM monthly_bills WHERE billing_period_id = $1 AND customer_id = $2;`, [dailyPeriod.id, farmers[2].customerId])).rows[0];
    assert.equal(toPaise(b3Partial.amount_paid), 75000);
    assert.equal(toPaise(b3Partial.remaining_payable), 125000);
    assert.equal(b3Partial.payment_status, 'PARTIALLY_PAID');

    // Negative balance carry-forward proof: next day Farmer 4 gets ₹1,200 milk on -₹600 opening -> +₹600 closing!
    await postMilkCollection(tenant, farmers[3], rateMeta, { businessDate: NEXT_DAY, shiftType: 'MORNING', milkCategory: 'COW', netWeight: 24, rate: 50 });
    const f4NextDay = await CanonicalFarmerAccountingService.calculateForFarmer(tenant.tenantDb, {
      organizationId: tenant.orgId,
      customerId: farmers[3].customerId,
      centerId: tenant.centerAId,
      periodStart: NEXT_DAY,
      periodEnd: NEXT_DAY,
      dairyTimezone: DAIRY_TZ,
    });
    assert.equal(f4NextDay.openingBalancePaise, -60000);
    assert.equal(f4NextDay.milkCollectionCreditsPaise, 120000);
    assert.equal(f4NextDay.closingBalancePaise, 60000);
    assert.equal(f4NextDay.netPayablePaise, 60000);
  });
});

// =============================================================================
// SUITE 2: FEED CASH/ONLINE, NEGATIVE -500 -> +700, ADVANCE EDGE CASES,
//          TIMEZONE BOUNDARIES, STRICT DATES, LEGACY COMPAT, CONCURRENCY & RBAC
// =============================================================================
describe('Focused Edge Cases: Feed Modes, Advance Installment Matrix, Timezone, Allocation & RBAC', () => {
  let tenant;
  let owner;
  let accountant;
  let rateMeta;
  let feedMeta;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({ dairyName: 'QA Edge Cases Dairy', adminRole: 'DAIRY_ADMIN' });
    await tenant.tenantDb.query(`UPDATE organizations SET timezone = $1 WHERE id = $2;`, [DAIRY_TZ, tenant.orgId]);
    owner = await seedStaff(tenant, { role: 'DAIRY_OWNER' });
    accountant = await seedStaff(tenant, { role: 'ACCOUNTANT' });
    rateMeta = await ensureRateChartAndShift(tenant);
    feedMeta = await seedFeedCatalogAndStock(tenant);
  });

  it('1. Feed CASH/ONLINE sales do not debit farmer ledger, and CASH_REFUND return does not credit farmer ledger twice', async () => {
    const f = await seedApprovedFarmer(tenant, { farmerCode: 'QA-FEED-CASH', fullName: 'Feed Cash Tester' });
    const cashSale = await api.post('/api/v1/feed/sales').set('Authorization', `Bearer ${tenant.adminToken}`).send({
      customerId: f.customerId, productId: feedMeta.productId, quantity: 1, centerId: tenant.centerAId, paymentMode: 'CASH', idempotencyKey: 'QA-CS-1',
    });
    assert.equal(cashSale.status, 201);
    const onlineSale = await api.post('/api/v1/feed/sales').set('Authorization', `Bearer ${tenant.adminToken}`).send({
      customerId: f.customerId, productId: feedMeta.productId, quantity: 1, centerId: tenant.centerAId, paymentMode: 'ONLINE', paymentReference: 'UPI-QA-99', idempotencyKey: 'QA-OS-1',
    });
    assert.equal(onlineSale.status, 201);
    // Duplicate feed sale replay
    const dupSale = await api.post('/api/v1/feed/sales').set('Authorization', `Bearer ${tenant.adminToken}`).send({
      customerId: f.customerId, productId: feedMeta.productId, quantity: 1, centerId: tenant.centerAId, paymentMode: 'CASH', idempotencyKey: 'QA-CS-1',
    });
    assert.ok(dupSale.status === 200 || dupSale.status === 201);
    assert.equal(dupSale.body.data.id, cashSale.body.data.id);

    // Cash refund return -> NO farmer ledger credit
    const ret = await api.post(`/api/v1/feed/sales/${cashSale.body.data.id}/return`).set('Authorization', `Bearer ${tenant.adminToken}`).send({
      returnQuantity: 1, stockCondition: 'SALEABLE', refundMode: 'CASH_REFUND', reason: 'Cash refund', idempotencyKey: 'QA-RET-CASH-1',
    });
    assert.equal(ret.status, 201);

    const acct = await tenant.tenantDb.query(`SELECT current_balance FROM customer_ledger_accounts WHERE customer_id = $1;`, [f.customerId]);
    assert.equal(Number(acct.rows[0].current_balance), 0);
  });

  it('2. Explicit negative carry-forward spec: Opening 0 + Milk 1000 - Feed 1500 = -500; Next day Milk 1200 => +700', async () => {
    const f = await seedApprovedFarmer(tenant, { farmerCode: 'QA-NEG-CF', fullName: 'Negative CarryForward' });
    await postMilkCollection(tenant, f, rateMeta, { businessDate: '2027-01-01', netWeight: 20, rate: 50 });
    await postLedgerTxn(tenant, f, { transactionType: 'FEED_PURCHASE_DEBIT', direction: 'DEBIT', amount: 1500, referenceEntity: 'FEED_SALE', createdAtIso: '2027-01-01T05:00:00.000Z' });
    const d1 = await CanonicalFarmerAccountingService.calculateForFarmer(tenant.tenantDb, {
      organizationId: tenant.orgId, customerId: f.customerId, centerId: tenant.centerAId, periodStart: '2027-01-01', periodEnd: '2027-01-01', dairyTimezone: DAIRY_TZ,
    });
    assert.equal(d1.closingBalancePaise, -50000);
    assert.equal(d1.netPayablePaise, 0);
    assert.equal(d1.amountDueToDairyPaise, 50000);

    await postMilkCollection(tenant, f, rateMeta, { businessDate: '2027-01-02', netWeight: 24, rate: 50 });
    const d2 = await CanonicalFarmerAccountingService.calculateForFarmer(tenant.tenantDb, {
      organizationId: tenant.orgId, customerId: f.customerId, centerId: tenant.centerAId, periodStart: '2027-01-02', periodEnd: '2027-01-02', dairyTimezone: DAIRY_TZ,
    });
    assert.equal(d2.openingBalancePaise, -50000);
    assert.equal(d2.milkCollectionCreditsPaise, 120000);
    assert.equal(d2.closingBalancePaise, 70000);
    assert.equal(d2.netPayablePaise, 70000);
  });

  it('3. Advance remainder paise distribution (₹1000/3 = 333.33, 333.33, 333.34), insufficient milk negative, concurrent bill gen 409, bill cancel reversal & legacy compat', async () => {
    const f = await seedApprovedFarmer(tenant, { farmerCode: 'QA-ADV-MAT', fullName: 'Advance Matrix Tester' });
    // Remainder schedule: 1000 / 3 = 333.33, 333.33, 333.34
    const req = await api.post('/api/v1/ledger/advances/request').set('Authorization', `Bearer ${f.customerToken}`).send({
      customerId: f.customerId, requestedAmount: 1000, reason: 'Vet medicine', recoveryType: 'INSTALLMENTS',
      accountingMode: 'INSTALLMENT_SCHEDULE', installmentCount: 3, firstDueDate: '2027-01-01', installmentFrequency: 'MONTHLY',
      idempotencyKey: 'QA-ADV-REM-1',
    });
    assert.equal(req.status, 201);
    // Farmer CANNOT approve own advance
    const selfApp = await api.post(`/api/v1/ledger/advances/${req.body.data.id}/approve`).set('Authorization', `Bearer ${f.customerToken}`).send({ approvedAmount: 1000 });
    assert.equal(selfApp.status, 403);
    assert.equal((await api.post(`/api/v1/ledger/advances/${req.body.data.id}/approve`).set('Authorization', `Bearer ${owner.token}`).send({ approvedAmount: 1000 })).status, 200);
    assert.equal((await api.post(`/api/v1/ledger/advances/${req.body.data.id}/disburse`).set('Authorization', `Bearer ${accountant.token}`).send({ disbursementChannel: 'CASH', idempotencyKey: 'QA-ADV-REM-DISB' })).status, 200);

    const insts = (await tenant.tenantDb.query(
      `SELECT installment_number, principal_amount FROM customer_advance_installments WHERE advance_id = $1 ORDER BY installment_number ASC;`,
      [req.body.data.id]
    )).rows.map((r) => toPaise(r.principal_amount));
    assert.deepEqual(insts, [33333, 33333, 33334]);

    // Insufficient milk on due date (₹100 milk vs ₹333.33 due installment) => applied in full, closing = -₹233.33!
    await postMilkCollection(tenant, f, rateMeta, { businessDate: '2027-01-01', netWeight: 2, rate: 50 });

    // Simultaneous bill generation requests -> exactly one 201 and one 409
    const [g1, g2] = await Promise.all([
      api.post('/api/v1/bills/generate').set('Authorization', `Bearer ${accountant.token}`).send({ customerId: f.customerId, periodStart: '2027-01-01', periodEnd: '2027-01-01' }),
      api.post('/api/v1/bills/generate').set('Authorization', `Bearer ${accountant.token}`).send({ customerId: f.customerId, periodStart: '2027-01-01', periodEnd: '2027-01-01' }),
    ]);
    const statuses = [g1.status, g2.status].sort();
    assert.deepEqual(statuses, [201, 409], `Expected [201, 409], got [${statuses}]`);
    const bill = g1.status === 201 ? g1.body.data : g2.body.data;
    assert.equal(toPaise(bill.advanceInstallmentDebit), 33333);
    assert.equal(toPaise(bill.closingBalance), -23333);
    assert.equal(toPaise(bill.netPayableAmount), 0);
    assert.equal(toPaise(bill.amountDueToDairy), 23333);

    // Cancel bill -> restores installment to DUE, restores advance outstanding to 1000, posts compensating ADVANCE_RECOVERY_CREDIT, 0 cash entries!
    const cashBefore = Number((await tenant.tenantDb.query(`SELECT COUNT(*)::int AS c FROM dairy_cash_bank_entries WHERE organization_id = $1;`, [tenant.orgId])).rows[0].c);
    const cancelRes = await api.post(`/api/v1/bills/${bill.id}/cancel`).set('Authorization', `Bearer ${accountant.token}`).send({ reason: 'Wrong date entered' });
    assert.equal(cancelRes.status, 200, JSON.stringify(cancelRes.body));
    const cashAfter = Number((await tenant.tenantDb.query(`SELECT COUNT(*)::int AS c FROM dairy_cash_bank_entries WHERE organization_id = $1;`, [tenant.orgId])).rows[0].c);
    assert.equal(cashAfter, cashBefore, 'Bill cancellation MUST NOT create bogus cash/bank entries');

    const inst1After = (await tenant.tenantDb.query(`SELECT status, recovered_amount FROM customer_advance_installments WHERE advance_id = $1 AND installment_number = 1;`, [req.body.data.id])).rows[0];
    assert.equal(inst1After.status, 'DUE');
    assert.equal(Number(inst1After.recovered_amount), 0);
    const advAfterCancel = (await tenant.tenantDb.query(`SELECT outstanding_amount FROM customer_advances WHERE id = $1;`, [req.body.data.id])).rows[0];
    assert.equal(Number(advAfterCancel.outstanding_amount), 1000);

    // Manual repayment & reversal on INSTALLMENT_SCHEDULE advance must NOT alter CUSTOMER_PAYABLE
    const balBeforeMan = Number((await tenant.tenantDb.query(`SELECT current_balance FROM customer_ledger_accounts WHERE customer_id = $1;`, [f.customerId])).rows[0].current_balance);
    const manRep = await api.post(`/api/v1/ledger/advances/${req.body.data.id}/recover`).set('Authorization', `Bearer ${accountant.token}`).send({
      amount: 333.33, recoveryMode: 'MANUAL_CASH', idempotencyKey: 'QA-MAN-REP-1',
    });
    assert.equal(manRep.status, 200, JSON.stringify(manRep.body));
    const balAfterMan = Number((await tenant.tenantDb.query(`SELECT current_balance FROM customer_ledger_accounts WHERE customer_id = $1;`, [f.customerId])).rows[0].current_balance);
    assert.equal(balAfterMan, balBeforeMan, 'Direct repayment on INSTALLMENT_SCHEDULE advance must credit ADVANCE_RECEIVABLE, not CUSTOMER_PAYABLE');
    const recId = manRep.body.recovery.id;
    const revMan = await api.post(`/api/v1/ledger/advances/recoveries/${recId}/reverse`).set('Authorization', `Bearer ${owner.token}`).send({
      reversalReason: 'Cheque bounced reversal', idempotencyKey: 'QA-MAN-REP-REV-1',
    });
    assert.equal(revMan.status, 200, JSON.stringify(revMan.body));
    assert.equal(Number((await tenant.tenantDb.query(`SELECT current_balance FROM customer_ledger_accounts WHERE customer_id = $1;`, [f.customerId])).rows[0].current_balance), balBeforeMan);

    // Legacy advance compatibility: debited once at disbursement, NOT double-debited during bill generation
    const legF = await seedApprovedFarmer(tenant, { farmerCode: 'QA-LEGACY', fullName: 'Legacy Advance Farmer' });
    const legReq = await api.post('/api/v1/ledger/advances/request').set('Authorization', `Bearer ${legF.customerToken}`).send({
      customerId: legF.customerId, requestedAmount: 2000, reason: 'Legacy full debit test', recoveryType: 'MONTHLY_BILL_DEDUCTION', idempotencyKey: 'QA-LEG-REQ-1',
    });
    assert.equal(legReq.status, 201);
    assert.equal(legReq.body.data.accountingMode, 'LEGACY_FULL_PRINCIPAL_DEBIT');
    await api.post(`/api/v1/ledger/advances/${legReq.body.data.id}/approve`).set('Authorization', `Bearer ${owner.token}`).send({ approvedAmount: 2000 });
    await api.post(`/api/v1/ledger/advances/${legReq.body.data.id}/disburse`).set('Authorization', `Bearer ${accountant.token}`).send({ disbursementChannel: 'CASH', idempotencyKey: 'QA-LEG-DISB-1' });
    await postMilkCollection(tenant, legF, rateMeta, { businessDate: '2027-01-01', netWeight: 60, rate: 50 }); // 3000
    const legBill = await api.post('/api/v1/bills/generate').set('Authorization', `Bearer ${accountant.token}`).send({
      customerId: legF.customerId, periodStart: '2027-01-01', periodEnd: '2027-01-01',
    });
    assert.equal(legBill.status, 201, JSON.stringify(legBill.body));
    assert.equal(toPaise(legBill.body.data.closingBalance), 100000, 'Legacy advance MUST be debited ONCE (3000 - 2000 = 1000), never double-debited');
  });

  it('4. Dairy timezone boundary (IST 2027-01-01 00:30 = UTC 2026-12-31T19:00Z), strict missing dates 400, unknown txn warning, milk-vs-ledger mismatch & cancelled milk exclusion', async () => {
    const f = await seedApprovedFarmer(tenant, { farmerCode: 'QA-TZ-01', fullName: 'Timezone Boundary Farmer' });
    // Feed purchase posted at 2026-12-31T19:00:00Z == 2027-01-01T00:30:00+05:30 IST
    await postLedgerTxn(tenant, f, {
      transactionType: 'FEED_PURCHASE_DEBIT', direction: 'DEBIT', amount: 250, referenceEntity: 'FEED_SALE',
      createdAtIso: '2026-12-31T19:00:00.000Z',
    });
    // Reversed milk collection (must be ignored!)
    await postMilkCollection(tenant, f, rateMeta, { businessDate: '2027-01-01', netWeight: 10, rate: 50, status: 'REVERSED', postLedgerCredit: false });
    // Completed milk collection (₹500)
    await postMilkCollection(tenant, f, rateMeta, { businessDate: '2027-01-01', netWeight: 10, rate: 50, status: 'COMPLETED' });

    const dec31 = await CanonicalFarmerAccountingService.calculateForFarmer(tenant.tenantDb, {
      organizationId: tenant.orgId, customerId: f.customerId, centerId: tenant.centerAId, periodStart: '2026-12-31', periodEnd: '2026-12-31', dairyTimezone: DAIRY_TZ,
    });
    assert.equal(dec31.feedPurchaseDebitsPaise, 0, 'IST midnight txn must NOT leak into 2026-12-31');

    const jan01 = await CanonicalFarmerAccountingService.calculateForFarmer(tenant.tenantDb, {
      organizationId: tenant.orgId, customerId: f.customerId, centerId: tenant.centerAId, periodStart: '2027-01-01', periodEnd: '2027-01-01', dairyTimezone: DAIRY_TZ,
    });
    assert.equal(jan01.feedPurchaseDebitsPaise, 25000, 'IST midnight txn MUST appear on 2027-01-01');
    assert.equal(jan01.milkCollectionCreditsPaise, 50000, 'Reversed milk MUST be excluded');
    assert.equal(jan01.closingBalancePaise, 25000);

    // Missing periodStart/periodEnd MUST be rejected 400 (no silent full-year default!)
    const missingDates = await api.post('/api/v1/bills/generate').set('Authorization', `Bearer ${accountant.token}`).send({ customerId: f.customerId });
    assert.equal(missingDates.status, 400);
    const invertedDates = await api.post('/api/v1/bills/generate').set('Authorization', `Bearer ${accountant.token}`).send({ customerId: f.customerId, periodStart: '2027-01-05', periodEnd: '2027-01-01' });
    assert.equal(invertedDates.status, 400);

    // Collection operator rejected on bill generation & cross-customer access blocked
    const opBill = await api.post('/api/v1/bills/generate').set('Authorization', `Bearer ${tenant.operatorToken}`).send({ customerId: f.customerId, periodStart: '2027-01-01', periodEnd: '2027-01-01' });
    assert.equal(opBill.status, 403);
    const f2 = await seedApprovedFarmer(tenant, { farmerCode: 'QA-RBAC-2', fullName: 'Other Farmer' });
    const crossCust = await api.get(`/api/v1/bills?customerId=${f.customerId}`).set('Authorization', `Bearer ${f2.customerToken}`);
    assert.equal(crossCust.status, 403);

    // Milk-vs-ledger mismatch detection (collection posted without matching ledger credit)
    await postMilkCollection(tenant, f2, rateMeta, { businessDate: '2027-01-01', netWeight: 10, rate: 50, postLedgerCredit: false });
    const mismatch = await CanonicalFarmerAccountingService.calculateForFarmer(tenant.tenantDb, {
      organizationId: tenant.orgId, customerId: f2.customerId, centerId: tenant.centerAId, periodStart: '2027-01-01', periodEnd: '2027-01-01', dairyTimezone: DAIRY_TZ,
    });
    assert.ok(mismatch.reconciliationErrors.some((e) => e.code === 'MILK_COLLECTION_VS_LEDGER_MISMATCH'));
  });

  it('5. Oldest-due-first multi-bill allocation works deterministically across 2 open bills', async () => {
    const f = await seedApprovedFarmer(tenant, { farmerCode: 'QA-MULTI-BILL', fullName: 'Multi Bill Farmer' });
    await seedVerifiedBankDetails(tenant, f, '200030004001', 'Multi Bill Farmer');
    await postMilkCollection(tenant, f, rateMeta, { businessDate: '2027-01-01', netWeight: 20, rate: 50 }); // 1000
    await postMilkCollection(tenant, f, rateMeta, { businessDate: '2027-01-02', netWeight: 30, rate: 50 }); // 1500
    const b1Res = await api.post('/api/v1/bills/generate').set('Authorization', `Bearer ${accountant.token}`).send({ customerId: f.customerId, periodStart: '2027-01-01', periodEnd: '2027-01-01' });
    const b2Res = await api.post('/api/v1/bills/generate').set('Authorization', `Bearer ${accountant.token}`).send({ customerId: f.customerId, periodStart: '2027-01-02', periodEnd: '2027-01-02' });
    assert.equal(b1Res.status, 201);
    assert.equal(b2Res.status, 201);
    const b1Id = b1Res.body.data.id;
    const b2Id = b2Res.body.data.id;

    // Batch covers only 2027-01-01..2027-01-01? Wait: ledger balance on 2027-01-02 is 2500 -> test batch over 2027-01-01..2027-01-02!
    const batch = await batchService.createBatch(
      { centerId: tenant.centerAId, billingPeriodStart: '2027-01-01', billingPeriodEnd: '2027-01-02', customerIds: [f.customerId], idempotencyKey: 'QA-MULTI-BATCH-1' },
      accountant.auth
    );
    const allocs = batch.beneficiaries[0].billAllocations;
    assert.equal(allocs.length, 2);
    assert.equal(allocs[0].billId, b1Id, 'Oldest bill must be allocated first');
    assert.equal(toPaise(allocs[0].amount), 100000);
    assert.equal(allocs[1].billId, b2Id);
    assert.equal(toPaise(allocs[1].amount), 150000);
  });
});
