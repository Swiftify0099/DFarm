import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';

const { buildPdfReportBuffer } = await import(
  pathToFileURL(
    path.resolve('services/backend/dist/application/services/reporting/ReportPdfGenerator.js')
  ).href
);
const { buildXlsxReportBuffer, buildCsvReportBuffer, sanitizeFormulaString } = await import(
  pathToFileURL(
    path.resolve('services/backend/dist/application/services/reporting/ReportSpreadsheetExporter.js')
  ).href
);
const { PdfJsCanvasPageRenderer } = await import(
  pathToFileURL(
    path.resolve('services/backend/dist/integrations/vision/PdfPageRenderer.js')
  ).href
);

function parseZipEntries(zipBuffer) {
  const entries = new Map();
  let offset = 0;
  while (offset + 30 <= zipBuffer.length) {
    const sig = zipBuffer.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const method = zipBuffer.readUInt16LE(offset + 8);
    const compSize = zipBuffer.readUInt32LE(offset + 18);
    const nameLen = zipBuffer.readUInt16LE(offset + 26);
    const extraLen = zipBuffer.readUInt16LE(offset + 28);
    const name = zipBuffer.subarray(offset + 30, offset + 30 + nameLen).toString('utf8');
    const dataStart = offset + 30 + nameLen + extraLen;
    const compSlice = zipBuffer.subarray(dataStart, dataStart + compSize);
    const raw = method === 8 ? zlib.inflateRawSync(compSlice) : compSlice;
    entries.set(name, raw.toString('utf8'));
    offset = dataStart + compSize;
  }
  return entries;
}

async function createStaffMember(
  tenant,
  { role, fullName, centerIds = [], tokenCenterId = undefined, permissions = [] }
) {
  const userId = crypto.randomUUID();
  const uname = `${role.toLowerCase().replace(/[^a-z0-9]/g, '')}-${crypto.randomBytes(3).toString('hex')}`;
  const phone = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;

  for (const db of [tenant.controlDb, tenant.tenantDb]) {
    await db.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE', NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [userId, tenant.orgId, uname, fullName, `${uname}@dfarm.local`, phone, role]
    );
    for (let i = 0; i < centerIds.length; i++) {
      await db.query(
        `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (user_id, center_id) DO NOTHING;`,
        [crypto.randomUUID(), userId, centerIds[i], i === 0]
      );
    }
  }

  const effectiveCenterId =
    tokenCenterId !== undefined
      ? tokenCenterId
      : centerIds.length === 1
        ? centerIds[0]
        : undefined;

  const token = tokenService.signToken({
    userId,
    organizationId: tenant.orgId,
    ...(effectiveCenterId ? { centerId: effectiveCenterId } : {}),
    role,
    actorType: 'STAFF',
    fullName,
    phoneNumber: phone,
    permissions,
  });

  return { userId, role, fullName, centerIds, token };
}

async function seedCollectionRow(
  tenant,
  farmer,
  {
    centerId,
    operatorId,
    shiftType = 'MORNING',
    milkCategory = 'COW',
    netWeight,
    measurementUnit = 'LITERS',
    ratePerUnit = 42,
    businessDate = '2026-12-18',
    fat = 4.2,
    snf = 8.5,
  }
) {
  const chartId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active, created_at)
     VALUES ($1, $2, $3, $4, $5, 'GRID', TRUE, NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [chartId, tenant.orgId, centerId, `Chart-${milkCategory}-${centerId.slice(0, 6)}`, milkCategory]
  );
  await tenant.tenantDb.query(
    `INSERT INTO rate_chart_versions (id, rate_chart_id, version_number, effective_from, is_approved, status, measurement_unit, base_rate, created_at)
     VALUES ($1, $2, 1, '2026-01-01T00:00:00Z', TRUE, 'PUBLISHED', $3, $4, NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [versionId, chartId, measurementUnit === 'KG' ? 'KG' : 'LITERS', ratePerUnit]
  );

  const shiftRes = await tenant.tenantDb.query(
    `INSERT INTO collection_shifts (center_id, shift_type, start_time, end_time, grace_period_minutes, is_active)
     VALUES ($1, $2, '05:00:00'::time, '22:00:00'::time, 30, TRUE)
     ON CONFLICT (center_id, shift_type) DO UPDATE SET is_active = EXCLUDED.is_active
     RETURNING id;`,
    [centerId, shiftType]
  );
  const shiftId = shiftRes.rows[0].id;

  const sessionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO collection_sessions (
       id, center_id, customer_id, business_date, shift_id, shift_type,
       selected_milk_category, identification_method, session_state,
       intake_sequence_uuid, started_at, completed_at, operator_id, device_id
     ) VALUES ($1, $2, $3, $4::date, $5, $6, $7, 'SUPERVISOR_MANUAL', 'COMPLETED', gen_random_uuid(), NOW(), NOW(), $8, 'DEV-TEST-01');`,
    [
      sessionId,
      centerId,
      farmer.customerId,
      businessDate,
      shiftId,
      shiftType,
      milkCategory,
      operatorId,
    ]
  );

  const totalAmount = Number((netWeight * ratePerUnit).toFixed(2));
  const collId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO milk_collections (
       id, organization_id, center_id, session_id, customer_id,
       business_date, shift_type, milk_category, net_weight, measurement_unit,
       fat_percentage, snf_percentage, applied_rate_per_unit,
       total_amount, rate_chart_version_id, device_id,
       client_intake_uuid, idempotency_key, transaction_status, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'DEV-TEST-01', $1, $16, 'COMPLETED', NOW());`,
    [
      collId,
      tenant.orgId,
      centerId,
      sessionId,
      farmer.customerId,
      businessDate,
      shiftType,
      milkCategory,
      netWeight,
      measurementUnit,
      fat,
      snf,
      ratePerUnit,
      totalAmount,
      versionId,
      `COLL-P8-${collId}`,
    ]
  );

  return { collId, totalAmount };
}

describe('Phase 8: Comprehensive Reports, Farmer Documents, PDF/XLSX/CSV & RBAC', () => {
  let tenant;
  let otherTenant;
  let owner;
  let managerA;
  let operatorA;
  let accountantA;
  let regStaffA;
  let revokedManager;
  let farmerA1;
  let farmerA2;
  let farmerB1;
  let farmerPending;
  let billA1PaidId;
  let payoutA1Id;
  let advanceA1Id;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyName: 'Sahyadri Cooperative Phase 8',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    otherTenant = await seedIsolatedDairyTenant({
      dairyName: 'Other Dairy Corp',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });

    owner = await createStaffMember(tenant, {
      role: 'DAIRY_OWNER',
      fullName: 'Owner Deshmukh',
      centerIds: [tenant.centerAId, tenant.centerBId],
      tokenCenterId: null,
      permissions: [
        'reports:dairy_read',
        'reports:read',
        'collections:view_all',
        'billing:read',
        'billing:manage',
        'payments:read',
        'advances:read',
        'advances:approve',
        'bonus:read',
        'sales:read',
        'dispatch:read',
        'feed:read',
        'audit:read',
        'devices:read',
        'rate_charts:read',
        'customers:read',
        'customers:approve',
        'dairy:read_staff',
        'accounts:cashbook_read',
      ],
    });

    managerA = await createStaffMember(tenant, {
      role: 'CENTER_MANAGER',
      fullName: 'Manager Center A',
      centerIds: [tenant.centerAId],
      permissions: [
        'reports:dairy_read',
        'collections:view_all',
        'billing:read',
        'advances:read',
        'bonus:read',
        'customers:read',
        'customers:approve',
        'rate_charts:read',
      ],
    });

    operatorA = await createStaffMember(tenant, {
      role: 'COLLECTION_OPERATOR',
      fullName: 'Operator Center A',
      centerIds: [tenant.centerAId],
      permissions: ['collections:view_session', 'rate_charts:read'],
    });

    accountantA = await createStaffMember(tenant, {
      role: 'ACCOUNTANT',
      fullName: 'Accountant Center A',
      centerIds: [tenant.centerAId],
      permissions: ['billing:read', 'billing:manage', 'payments:read', 'advances:read', 'ledger:read'],
    });

    regStaffA = await createStaffMember(tenant, {
      role: 'REGISTRATION_OFFICER',
      fullName: 'Registration Officer A',
      centerIds: [tenant.centerAId],
      permissions: ['customers:read', 'customers:register', 'customers:approve'],
    });

    // Revoked manager holds valid signature claiming center A but zero rows in user_center_assignments
    revokedManager = await createStaffMember(tenant, {
      role: 'CENTER_MANAGER',
      fullName: 'Revoked Manager',
      centerIds: [],
      tokenCenterId: tenant.centerAId,
      permissions: ['reports:dairy_read', 'collections:view_all', 'billing:read'],
    });

    farmerA1 = await seedApprovedFarmer(tenant, {
      farmerCode: 'F-P8-A1',
      fullName: 'रमेश पाटील (Farmer A1)',
      centerId: tenant.centerAId,
      milkCategory: 'COW',
    });
    farmerA2 = await seedApprovedFarmer(tenant, {
      farmerCode: 'F-P8-A2',
      fullName: '=CMD|"/C calc"!A0',
      centerId: tenant.centerAId,
      milkCategory: 'BUFFALO',
    });
    farmerB1 = await seedApprovedFarmer(tenant, {
      farmerCode: 'F-P8-B1',
      fullName: 'Center B Farmer',
      centerId: tenant.centerBId,
      milkCategory: 'COW',
    });
    farmerPending = await seedApprovedFarmer(tenant, {
      farmerCode: 'F-P8-PND',
      fullName: 'Pending Kisan',
      centerId: tenant.centerAId,
      registrationStatus: 'PENDING_APPROVAL',
      status: 'INACTIVE',
    });

    // Mask PII & bank details on farmerA1
    await tenant.tenantDb.query(
      `UPDATE customers
       SET bank_ifsc_code = 'SBIN0001234', bank_account_mask = '987654321012'
       WHERE id = $1;`,
      [farmerA1.customerId]
    );

    // Seed strict KG vs LITERS + UNKNOWN unit collections across Center A and Center B
    await seedCollectionRow(tenant, farmerA1, {
      centerId: tenant.centerAId,
      operatorId: operatorA.userId,
      shiftType: 'MORNING',
      milkCategory: 'COW',
      netWeight: 12.5,
      measurementUnit: 'LITERS',
      ratePerUnit: 40,
      businessDate: '2026-12-18',
    });
    await seedCollectionRow(tenant, farmerA1, {
      centerId: tenant.centerAId,
      operatorId: operatorA.userId,
      shiftType: 'EVENING',
      milkCategory: 'BUFFALO',
      netWeight: 10.0,
      measurementUnit: 'KG',
      ratePerUnit: 60,
      businessDate: '2026-12-18',
    });
    await seedCollectionRow(tenant, farmerA2, {
      centerId: tenant.centerAId,
      operatorId: operatorA.userId,
      shiftType: 'MORNING',
      milkCategory: 'BUFFALO',
      netWeight: 5.0,
      measurementUnit: 'CAN',
      ratePerUnit: 50,
      businessDate: '2026-12-18',
    });
    await seedCollectionRow(tenant, farmerB1, {
      centerId: tenant.centerBId,
      operatorId: tenant.adminId,
      shiftType: 'MORNING',
      milkCategory: 'COW',
      netWeight: 100.0,
      measurementUnit: 'LITERS',
      ratePerUnit: 45,
      businessDate: '2026-12-18',
    });

    // Seed ledger, billing periods, bills (PAID, UNPAID, CANCELLED), payout, advance, recovery, bonus, audit
    await tenant.tenantDb.query(
      `UPDATE customer_ledger_accounts
       SET current_balance = 1650.00
       WHERE customer_id = $1;`,
      [farmerA1.customerId]
    );
    await tenant.tenantDb.query(
      `INSERT INTO ledger_transactions (
         id, organization_id, center_id, customer_id, transaction_type, direction,
         amount, balance_after, reference_entity, reference_id, description, idempotency_key, created_by, created_at
       ) VALUES (
         $1, $2, $3, $4, 'MILK_COLLECTION_CREDIT', 'CREDIT',
         1100.00, 1650.00, 'MILK_COLLECTION', $1, 'Cow & Buffalo Milk Intake', $5, $6, NOW()
       );`,
      [crypto.randomUUID(), tenant.orgId, tenant.centerAId, farmerA1.customerId, `LED-${crypto.randomUUID()}`, operatorA.userId]
    );

    const bpId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO billing_periods (id, organization_id, center_id, period_name, start_date, end_date, cycle_type, status)
       VALUES ($1, $2, $3, 'Dec 2026 Cycle', '2026-12-01', '2026-12-31', 'CALENDAR_MONTH', 'FINALIZED');`,
      [bpId, tenant.orgId, tenant.centerAId]
    );

    billA1PaidId = crypto.randomUUID();
    const billUnpaidId = crypto.randomUUID();
    const billCancelledId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO monthly_bills (
         id, billing_period_id, customer_id, center_id, organization_id, bill_number, bill_status,
         payment_status, amount_paid, remaining_payable, total_milk_weight, gross_milk_amount,
         total_credits, total_debits, closing_balance, net_payable_amount
       ) VALUES
         ($1, $4, $5, $6, $7, 'BILL-P8-001', 'FINALIZED', 'PAID', 500, 0, 12.5, 500, 500, 0, 0, 500),
         ($2, $4, $5, $6, $7, 'BILL-P8-002', 'FINALIZED', 'UNPAID', 0, 600, 10, 600, 600, 0, 600, 600),
         ($3, $4, $5, $6, $7, 'BILL-P8-CANC', 'CANCELLED', 'UNPAID', 0, 0, 8, 999, 999, 0, 0, 999);`,
      [billA1PaidId, billUnpaidId, billCancelledId, bpId, farmerA1.customerId, tenant.centerAId, tenant.orgId]
    );

    payoutA1Id = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO customer_payouts (
         id, organization_id, center_id, customer_id, amount, currency, payment_method,
         status, reference_number, idempotency_key, bank_account_mask, bank_ifsc, linked_bill_id, settled_at, created_by
       ) VALUES (
         $1, $2, $3, $4, 500.00, 'INR', 'BANK_TRANSFER', 'SETTLED', 'UTR-P8-500', $5, '987654321012', 'SBIN0001234', $6, NOW(), $7
       );`,
      [payoutA1Id, tenant.orgId, tenant.centerAId, farmerA1.customerId, `PAY-${payoutA1Id}`, billA1PaidId, accountantA.userId]
    );

    advanceA1Id = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO customer_advances (
         id, organization_id, customer_id, center_id, advance_date, principal_amount, requested_amount,
         approved_amount, recovery_type, total_recovered_amount, outstanding_amount, status,
         disbursed_by, disbursed_at, disbursement_receipt_number, disbursement_reference, reason, idempotency_key
       ) VALUES (
         $1, $2, $3, $4, '2026-12-05', 1000.00, 1000.00, 1000.00, 'MANUAL', 250.00, 750.00, 'ACTIVE',
         $5, NOW(), 'ADVR-P8-1000', 'ADV-P8-1000', 'Fodder Loan', $6
       );`,
      [advanceA1Id, tenant.orgId, farmerA1.customerId, tenant.centerAId, accountantA.userId, `ADVK-${advanceA1Id}`]
    );

    await tenant.tenantDb.query(
      `INSERT INTO customer_advance_recoveries (
         id, advance_id, organization_id, center_id, customer_id, amount, recovery_mode,
         reference_number, idempotency_key, recovered_by, recovered_at, notes
       ) VALUES (
         $1, $2, $3, $4, $5, 250.00, 'MANUAL_CASH', 'REC-P8-250', $6, $7, NOW(), 'Partial recovery'
       );`,
      [crypto.randomUUID(), advanceA1Id, tenant.orgId, tenant.centerAId, farmerA1.customerId, `RECK-${crypto.randomUUID()}`, accountantA.userId]
    );

    const bonPeriodId = crypto.randomUUID();
    const bonSchemeId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO annual_bonus_periods (id, organization_id, period_code, name, period_type, financial_year, start_date, end_date, status, created_by)
       VALUES ($1, $2, 'FY2627', 'FY 2026-27 Bonus Cycle', 'ANNUAL', '2026-27', '2026-04-01', '2027-03-31', 'OPEN', $3);`,
      [bonPeriodId, tenant.orgId, owner.userId]
    );
    await tenant.tenantDb.query(
      `INSERT INTO annual_bonus_schemes (
         id, organization_id, center_id, period_id, scheme_code, name, financial_year,
         start_date, end_date, calculation_model, created_by
       ) VALUES ($1, $2, $3, $4, 'BON-FY27', 'Annual Loyalty Bonus', '2026-27', '2026-04-01', '2027-03-31', 'HYBRID', $5);`,
      [bonSchemeId, tenant.orgId, tenant.centerAId, bonPeriodId, owner.userId]
    );
    const bonAllocId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO annual_bonus_allocations (
         id, scheme_id, organization_id, center_id, customer_id, total_liters, active_days,
         fixed_component, volume_component, quality_component, calculated_amount, final_bonus_amount,
         payout_status, idempotency_key
       ) VALUES ($1, $2, $3, $4, $5, 22.5, 18, 500, 450, 150, 1100, 1100, 'POSTED', $6);`,
      [bonAllocId, bonSchemeId, tenant.orgId, tenant.centerAId, farmerA1.customerId, `BONA-${bonAllocId}`]
    );
  });

  it('strictly separates KG and LITERS and excludes/flags unknown units across collection reports', async () => {
    const res = await api
      .get('/api/v1/reports/collections?fromDate=2026-12-01&toDate=2026-12-31&locale=en')
      .set('Authorization', `Bearer ${managerA.token}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    // Center A has 12.5 LITERS (farmerA1), 10.0 KG (farmerA1), and 5.0 CAN (farmerA2, unknown).
    // Center B's 100 LITERS must NOT leak into Center A manager totals!
    assert.equal(res.body.summary.totalLiters, 12.5);
    assert.equal(res.body.summary.totalKg, 10.0);
    assert.equal(res.body.summary.unknownUnitCount, 1);
    assert.equal(res.body.summary.totalAmount, 1350); // 12.5*40 + 10*60 + 5*50

    const ownerRes = await api
      .get('/api/v1/reports/shift-summary?fromDate=2026-12-01&toDate=2026-12-31')
      .set('Authorization', `Bearer ${owner.token}`);
    assert.equal(ownerRes.status, 200);
    assert.equal(ownerRes.body.summary.totalLiters, 112.5); // 12.5 (A) + 100.0 (B)
    assert.equal(ownerRes.body.summary.totalKg, 10.0);
  });

  it('enforces RBAC, SQL center isolation, revoked assignment denial, and cross-tenant boundaries', async () => {
    // Center A manager denied requesting Center B
    const crossCenter = await api
      .get(`/api/v1/reports/shift-summary?centerId=${tenant.centerBId}`)
      .set('Authorization', `Bearer ${managerA.token}`);
    assert.equal(crossCenter.status, 403);

    // Revoked manager (no DB user_center_assignments rows) denied even with stale center token
    const revokedRes = await api
      .get('/api/v1/reports/shift-summary')
      .set('Authorization', `Bearer ${revokedManager.token}`);
    assert.equal(revokedRes.status, 403);

    // Operator can view shift summary and rate charts, denied billing/audit/cash-bank-book
    assert.equal(
      (await api.get('/api/v1/reports/shift-summary').set('Authorization', `Bearer ${operatorA.token}`)).status,
      200
    );
    assert.equal(
      (await api.get('/api/v1/reports/rate-charts').set('Authorization', `Bearer ${operatorA.token}`)).status,
      200
    );
    assert.equal(
      (await api.get('/api/v1/reports/billing-obligations').set('Authorization', `Bearer ${operatorA.token}`)).status,
      403
    );
    assert.equal(
      (await api.get('/api/v1/reports/audit-history').set('Authorization', `Bearer ${operatorA.token}`)).status,
      403
    );

    // Registration staff allowed directory & pending approvals (Center A only), blocked on P&L
    const regDir = await api
      .get('/api/v1/reports/registration-directory')
      .set('Authorization', `Bearer ${regStaffA.token}`);
    assert.equal(regDir.status, 200);
    assert.ok(regDir.body.data.every((r) => !String(r.farmerCode).includes('B1')));
    assert.equal(
      (await api.get('/api/v1/reports/profit-loss').set('Authorization', `Bearer ${regStaffA.token}`)).status,
      403
    );

    // Accountant allowed billing obligations & cancelled bill excluded from remaining due total
    const acctBill = await api
      .get('/api/v1/reports/billing-obligations')
      .set('Authorization', `Bearer ${accountantA.token}`);
    assert.equal(acctBill.status, 200);
    assert.equal(acctBill.body.summary.totalNetPayable, 1100); // 500 PAID + 600 UNPAID (999 CANCELLED excluded!)
    assert.equal(acctBill.body.summary.totalRemainingDue, 600);

    // Cross-tenant access blocked
    const crossTenant = await api
      .get('/api/v1/reports/farmer-documents/ACCOUNT_STATEMENT')
      .set('Authorization', `Bearer ${farmerA1.customerToken}`)
      .set('x-dairy-tenant-id', otherTenant.orgId);
    assert.equal(crossTenant.status, 403);
  });

  it('serves all 8 Farmer documents accurately with strict ownership, pending denial, and PII masking', async () => {
    const docTypes = [
      'ACCOUNT_STATEMENT',
      'MILK_COLLECTION',
      'MONTHLY_BILL',
      'PAYMENT_RECEIPT',
      'ADVANCE_STATEMENT',
      'ADVANCE_RECOVERY',
      'ANNUAL_BONUS',
      'OUTSTANDING_BALANCE',
    ];

    for (const dt of docTypes) {
      const res = await api
        .get(`/api/v1/reports/farmer-documents/${dt}?locale=mr`)
        .set('Authorization', `Bearer ${farmerA1.customerToken}`);
      assert.equal(res.status, 200, `Expected 200 for ${dt}, got ${res.status}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.document.documentType, dt);
      assert.ok(res.body.document.referenceNumber);
      const serialized = JSON.stringify(res.body.document);
      assert.equal(serialized.includes('987654321012'), false, `Full bank account leaked in ${dt}`);
    }

    // Verify monthly bill statement totals exclude cancelled bills
    const billDocRes = await api
      .get('/api/v1/reports/farmer-documents/MONTHLY_BILL?locale=en')
      .set('Authorization', `Bearer ${farmerA1.customerToken}`);
    assert.equal(billDocRes.status, 200);
    assert.equal(billDocRes.body.summary.totalNetPayable, 1100);
    assert.equal(billDocRes.body.summary.totalRemainingDue, 600);

    // Cross-farmer blocked
    const crossFarmer = await api
      .get(`/api/v1/reports/farmer-documents/ACCOUNT_STATEMENT?customerId=${farmerA2.customerId}`)
      .set('Authorization', `Bearer ${farmerA1.customerToken}`);
    assert.equal(crossFarmer.status, 403);

    // Pending farmer blocked
    const pendingRes = await api
      .get('/api/v1/reports/farmer-documents/ACCOUNT_STATEMENT')
      .set('Authorization', `Bearer ${farmerPending.customerToken}`);
    assert.equal(pendingRes.status, 403);

    // Center A manager blocked from accessing Center B farmer document
    const crossCenterDoc = await api
      .get(`/api/v1/reports/farmer-documents/ACCOUNT_STATEMENT?customerId=${farmerB1.customerId}`)
      .set('Authorization', `Bearer ${managerA.token}`);
    assert.equal(crossCenterDoc.status, 403);

    // Invalid document type -> 400
    const badType = await api
      .get('/api/v1/reports/farmer-documents/UNKNOWN_DOC')
      .set('Authorization', `Bearer ${farmerA1.customerToken}`);
    assert.equal(badType.status, 400);

    // Upgraded Bill PDF respects self-only access + no-store
    const ownBillPdf = await api
      .get(`/api/v1/bills/${billA1PaidId}/pdf?locale=mr`)
      .set('Authorization', `Bearer ${farmerA1.customerToken}`);
    assert.equal(ownBillPdf.status, 200);
    assert.match(ownBillPdf.headers['content-type'], /application\/pdf/i);
    assert.match(ownBillPdf.headers['cache-control'] || '', /no-store/i);
    assert.ok(ownBillPdf.body.subarray(0, 5).toString('utf8').startsWith('%PDF-'));

    const crossBillPdf = await api
      .get(`/api/v1/bills/${billA1PaidId}/pdf`)
      .set('Authorization', `Bearer ${farmerB1.customerToken}`);
    assert.equal(crossBillPdf.status, 403);
  });

  it('generates valid multi-page EN/MR/KN PDFs, OOXML .xlsx workbooks, formula-safe UTF-8 CSVs, and export audit logs', async () => {
    // 1. Live HTTP XLSX export (Marathi) -> inspect ZIP entries & numeric precision & formula neutralization
    const xlsxRes = await api
      .get('/api/v1/reports/farmer-collection?format=xlsx&locale=mr&fromDate=2026-12-01&toDate=2026-12-31')
      .set('Authorization', `Bearer ${managerA.token}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    assert.equal(xlsxRes.status, 200);
    assert.match(xlsxRes.headers['cache-control'] || '', /no-store/i);
    assert.equal(xlsxRes.body[0], 0x50); // 'P'
    assert.equal(xlsxRes.body[1], 0x4b); // 'K'
    const zipMap = parseZipEntries(xlsxRes.body);
    assert.ok(zipMap.has('[Content_Types].xml'));
    assert.ok(zipMap.has('xl/workbook.xml'));
    assert.ok(zipMap.has('xl/worksheets/sheet1.xml'));
    const sheetXml = zipMap.get('xl/worksheets/sheet1.xml');
    assert.ok(sheetXml.includes('state="frozen"'), 'Excel worksheet must freeze header row');
    assert.ok(
      sheetXml.includes("'&apos;=CMD".slice(1)) || sheetXml.includes('&apos;=CMD|'),
      'Dangerous formula cell in farmerA2 must be escaped cleanly in XML'
    );

    // 2. Live HTTP CSV export (Kannada) -> BOM + formula injection neutralization + no Center B leakage
    const csvRes = await api
      .get('/api/v1/reports/farmer-collection?format=csv&locale=kn&fromDate=2026-12-01&toDate=2026-12-31')
      .set('Authorization', `Bearer ${managerA.token}`);
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers['cache-control'] || '', /no-store/i);
    assert.ok(csvRes.text.includes('रमेश पाटील'));
    assert.ok(!csvRes.text.includes('Center B Farmer'));
    assert.ok(csvRes.text.includes(`"'=CMD`));
    assert.equal(sanitizeFormulaString('+cmd'), `'+cmd`);
    assert.equal(sanitizeFormulaString('-2+3'), `'-2+3`);
    assert.equal(sanitizeFormulaString('@SUM(A1:A2)'), `'@SUM(A1:A2)`);

    // 3. Farmer PDF export triggers audit log entry without sensitive content
    const docPdfRes = await api
      .get('/api/v1/reports/farmer-documents/ACCOUNT_STATEMENT?format=pdf&locale=kn')
      .set('Authorization', `Bearer ${farmerA1.customerToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    assert.equal(docPdfRes.status, 200);
    assert.ok(docPdfRes.body.subarray(0, 5).toString('utf8').startsWith('%PDF-'));

    const auditCheck = await tenant.tenantDb.query(
      `SELECT action, entity_type, new_values FROM audit_logs WHERE organization_id = $1 AND action IN ('REPORT_EXPORTED', 'FARMER_DOCUMENT_EXPORTED');`,
      [tenant.orgId]
    );
    assert.ok(auditCheck.rows.length >= 2);
    const allAuditJson = JSON.stringify(auditCheck.rows);
    assert.equal(allAuditJson.includes('987654321012'), false);

    // 4. Multi-page Unicode PDF visual rendering check in Chromium pdf.js renderer
    const multiRows = Array.from({ length: 48 }, (_, i) => ({
      date: `2026-12-${String((i % 28) + 1).padStart(2, '0')}`,
      farmerName: i % 2 === 0 ? `गणेश शिंदे #${i + 1}` : `ಮಹೇಶ್ ಗೌಡ #${i + 1}`,
      liters: 14.5,
      kg: 0,
      amount: 609.0,
    }));
    const multiDoc = {
      documentType: 'MILK_COLLECTION',
      title: 'मासिक दूध संकलन अहवाल / ಮಾಸಿಕ ಹಾಲು ಸಂಗ್ರಹಣೆ ವರದಿ',
      subtitle: 'Devanagari & Kannada Unicode Multi-Page Verification Report',
      referenceNumber: 'PDF-MULTI-800',
      dairyName: 'Sahyadri Cooperative Dairy',
      centerLabel: 'Center A',
      periodLabel: '2026-12-01 – 2026-12-18',
      generatedAtIso: new Date().toISOString(),
      locale: 'mr',
      orientation: 'portrait',
      sheets: [
        {
          name: 'Entries',
          columns: [
            { key: 'date', header: 'दिनांक', type: 'date', widthRatio: 1 },
            { key: 'farmerName', header: 'शेतकरी', type: 'string', widthRatio: 2 },
            { key: 'liters', header: 'लिटर', type: 'quantity', decimals: 3, widthRatio: 1 },
            { key: 'kg', header: 'किलो', type: 'quantity', decimals: 3, widthRatio: 1 },
            { key: 'amount', header: 'रक्कम', type: 'currency', decimals: 2, widthRatio: 1.2 },
          ],
          rows: multiRows,
          totalsRow: { date: '', farmerName: 'एकूण', liters: 696, kg: 0, amount: 29232 },
        },
      ],
    };
    const pdfBuf = await buildPdfReportBuffer(multiDoc);
    const renderer = new PdfJsCanvasPageRenderer();
    const pages = await renderer.renderPdfBufferToImages(pdfBuf, { maxPages: 4, scale: 1.5 });
    assert.ok(pages.length >= 2, `Expected multi-page PDF (>= 2 pages), got ${pages.length}`);

    // Unit check direct XLSX multi-sheet export
    const multiXlsx = buildXlsxReportBuffer(multiDoc);
    const directZip = parseZipEntries(multiXlsx);
    assert.ok(directZip.get('xl/worksheets/sheet1.xml').includes('t="n"'));
    assert.ok(buildCsvReportBuffer(multiDoc).subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])));
  });
});
