import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api as http, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';

async function api(method, path, { token, headers = {}, body } = {}) {
  const m = method.toLowerCase();
  let req = http[m](path);
  if (token) req = req.set('Authorization', `Bearer ${token}`);
  for (const [k, v] of Object.entries(headers)) {
    req = req.set(k, v);
  }
  if (body !== undefined) {
    req = req.send(body);
  }
  return req;
}

const { LedgerController } = await import('../dist/modules/ledger/ledger.controller.js');
const { assertValidStrictTenantContext } = await import('../dist/modules/shared/strict-tenant-context.js');
const { tenantDbManager } = await import('../dist/infrastructure/database/TenantDatabaseManager.js');

async function seedOwnerActor(tenant, fullName = 'Dairy Owner') {
  const userId = crypto.randomUUID();
  const uname = `owner-${userId.slice(0, 8)}`;
  const phone = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;

  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'DAIRY_OWNER', 'DAIRY_OWNER', 'ACTIVE', NOW(), NOW());`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone]
  );
  await tenant.tenantDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'DAIRY_OWNER', 'ACTIVE', NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone]
  );
  await tenant.controlDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW())
     ON CONFLICT (user_id, center_id) DO NOTHING;`,
    [crypto.randomUUID(), userId, tenant.centerAId]
  );
  await tenant.tenantDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW())
     ON CONFLICT (user_id, center_id) DO NOTHING;`,
    [crypto.randomUUID(), userId, tenant.centerAId]
  );

  const token = tokenService.signToken({
    userId,
    organizationId: tenant.orgId,
    centerId: tenant.centerAId,
    role: 'DAIRY_OWNER',
    actorType: 'STAFF',
    fullName,
    phoneNumber: phone,
  });

  return { userId, token, phone };
}

describe('D1 — Strict Tenant Isolation, Parameterized SQL & Ledger Scope Regression', () => {
  let tenantA;
  let tenantB;
  let ownerA;
  let checkerA;
  let ownerB;
  let farmerA;
  let farmerB;
  let superAdminToken;
  let disabledOrgId;
  let disabledOwnerToken;

  before(async () => {
    tenantA = await seedIsolatedDairyTenant({ dairyCode: 'D1_ISO_A', dairyName: 'D1 Isolation A' });
    tenantB = await seedIsolatedDairyTenant({ dairyCode: 'D1_ISO_B', dairyName: 'D1 Isolation B' });

    ownerA = await seedOwnerActor(tenantA, 'Owner Alpha');
    checkerA = await seedOwnerActor(tenantA, 'Checker Alpha');
    ownerB = await seedOwnerActor(tenantB, 'Owner Beta');

    farmerA = await seedApprovedFarmer(tenantA, {
      fullName: 'Farmer Alpha',
      farmerCode: 'FA-001',
      mobileNumber: '+919811100001',
    });
    farmerB = await seedApprovedFarmer(tenantB, {
      fullName: 'Farmer Beta',
      farmerCode: 'FB-001',
      mobileNumber: '+919811100002',
    });

    // Seed distinct ledger accounts + transactions in Tenant A and Tenant B
    await tenantA.tenantDb.query(
      `INSERT INTO customer_ledger_accounts (id, organization_id, customer_id, currency, current_balance, last_transaction_at, updated_at)
       VALUES ($1, $2, $3, 'INR', 1250.50, NOW(), NOW())
       ON CONFLICT (customer_id) DO UPDATE SET current_balance = EXCLUDED.current_balance, updated_at = NOW();`,
      [crypto.randomUUID(), tenantA.orgId, farmerA.customerId]
    );
    await tenantA.tenantDb.query(
      `INSERT INTO ledger_transactions (id, organization_id, center_id, customer_id, transaction_type, direction, amount, balance_after, reference_entity, reference_id, description, idempotency_key, created_by, created_at)
       VALUES ($1, $2, $3, $4, 'MILK_COLLECTION_CREDIT', 'CREDIT', 1250.50, 1250.50, 'MILK_COLLECTION', $5, 'Alpha Milk Credit', $6, $7, NOW());`,
      [crypto.randomUUID(), tenantA.orgId, tenantA.centerAId, farmerA.customerId, crypto.randomUUID(), `d1-a-${crypto.randomUUID()}`, ownerA.userId]
    );

    await tenantB.tenantDb.query(
      `INSERT INTO customer_ledger_accounts (id, organization_id, customer_id, currency, current_balance, last_transaction_at, updated_at)
       VALUES ($1, $2, $3, 'INR', 9876.25, NOW(), NOW())
       ON CONFLICT (customer_id) DO UPDATE SET current_balance = EXCLUDED.current_balance, updated_at = NOW();`,
      [crypto.randomUUID(), tenantB.orgId, farmerB.customerId]
    );
    await tenantB.tenantDb.query(
      `INSERT INTO ledger_transactions (id, organization_id, center_id, customer_id, transaction_type, direction, amount, balance_after, reference_entity, reference_id, description, idempotency_key, created_by, created_at)
       VALUES ($1, $2, $3, $4, 'MILK_COLLECTION_CREDIT', 'CREDIT', 9876.25, 9876.25, 'MILK_COLLECTION', $5, 'Beta Secret Credit', $6, $7, NOW());`,
      [crypto.randomUUID(), tenantB.orgId, tenantB.centerAId, farmerB.customerId, crypto.randomUUID(), `d1-b-${crypto.randomUUID()}`, ownerB.userId]
    );

    // Super admin token (must be rejected on strict operational tenant routes)
    const saId = crypto.randomUUID();
    const saPhone = `+9199${Math.floor(10000000 + Math.random() * 89999999)}`;
    await tenantA.controlDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'Platform Super Admin', $4, $5, 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE', NOW(), NOW());`,
      [saId, tenantA.orgId, `sa-${saId.slice(0, 8)}`, `sa-${saId.slice(0, 8)}@test.local`, saPhone]
    );
    superAdminToken = tokenService.signToken({
      userId: saId,
      organizationId: tenantA.orgId,
      role: 'SUPER_ADMIN',
      actorType: 'STAFF',
      fullName: 'Platform Super Admin',
      phoneNumber: saPhone,
    });

    // Disabled organization
    disabledOrgId = crypto.randomUUID();
    await tenantA.controlDb.query(
      `INSERT INTO organizations (id, code, name, status, created_at, updated_at)
       VALUES ($1, $2, 'Disabled Dairy', 'SUSPENDED', NOW(), NOW());`,
      [disabledOrgId, `DIS-${disabledOrgId.slice(0, 6)}`]
    );
    const disUserId = crypto.randomUUID();
    const disPhone = `+9197${Math.floor(10000000 + Math.random() * 89999999)}`;
    await tenantA.controlDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'Disabled Owner', $4, $5, 'DAIRY_OWNER', 'DAIRY_OWNER', 'ACTIVE', NOW(), NOW());`,
      [disUserId, disabledOrgId, `dis-${disUserId.slice(0, 8)}`, `dis-${disUserId.slice(0, 8)}@test.local`, disPhone]
    );
    disabledOwnerToken = tokenService.signToken({
      userId: disUserId,
      organizationId: disabledOrgId,
      role: 'DAIRY_OWNER',
      actorType: 'STAFF',
      fullName: 'Disabled Owner',
      phoneNumber: disPhone,
    });
  });

  it('rejects missing, invalid, disabled, client-overridden, and SUPER_ADMIN tenant contexts', async () => {
    await assert.rejects(
      () => assertValidStrictTenantContext(undefined),
      (err) => err.code === 'TENANT_CONTEXT_MISSING'
    );
    await assert.rejects(
      () => assertValidStrictTenantContext({ userId: ownerA.userId, organizationId: 'not-a-uuid', role: 'DAIRY_OWNER' }),
      (err) => err.code === 'INVALID_TENANT_CONTEXT'
    );
    await assert.rejects(
      () => assertValidStrictTenantContext({ userId: ownerA.userId, organizationId: crypto.randomUUID(), role: 'DAIRY_OWNER' }),
      (err) => err.code === 'INVALID_TENANT_CONTEXT'
    );

    // Disabled organization
    const disRes = await api('GET', '/api/v1/employees', { token: disabledOwnerToken });
    assert.equal(disRes.status, 403);
    assert.ok(
      ['ORG_SUSPENDED', 'TENANT_ORGANIZATION_DISABLED'].includes(disRes.body?.error?.code || disRes.body?.code),
      `Unexpected error body: ${JSON.stringify(disRes.body)}`
    );

    // Client-supplied header / query / body override attempts
    const hdrRes = await api('GET', '/api/v1/employees', {
      token: ownerA.token,
      headers: { 'x-organization-id': tenantB.orgId },
    });
    assert.equal(hdrRes.status, 403);
    assert.equal(hdrRes.body?.error?.code, 'CROSS_ORG_ACCESS_DENIED');

    const qryRes = await api('GET', `/api/v1/employees?organizationId=${tenantB.orgId}`, {
      token: ownerA.token,
    });
    assert.equal(qryRes.status, 403);

    const bodyRes = await api('POST', '/api/v1/employees', {
      token: ownerA.token,
      body: {
        organizationId: tenantB.orgId,
        firstName: 'Spoof',
        lastName: 'Attempt',
        mobileNumber: '+919111122223',
        joiningDate: '2026-12-01',
        designation: 'Operator',
        department: 'Collection',
      },
    });
    assert.equal(bodyRes.status, 403);

    // SUPER_ADMIN cannot bypass operational employee/payroll/ledger endpoints
    const saEmp = await api('GET', '/api/v1/employees', { token: superAdminToken });
    assert.equal(saEmp.status, 403);
    const saPay = await api('GET', '/api/v1/payroll', { token: superAdminToken });
    assert.equal(saPay.status, 403);
    const saLed = await api('GET', `/api/v1/ledger/entries?customerId=${farmerA.customerId}`, {
      token: superAdminToken,
    });
    assert.equal(saLed.status, 403);

    // No tenant fallback to central pool
    assert.equal(tenantDbManager.isPlatformFederationDairy(tenantA.orgId), false);
  });

  it('enforces full cross-tenant isolation across Employees, Attendance, Salary, Advances & Payroll', async () => {
    // 1. Create employee in Tenant A and Tenant B
    const empARes = await api('POST', '/api/v1/employees', {
      token: ownerA.token,
      body: {
        employeeCode: 'EMP-A01',
        firstName: 'Ramesh',
        lastName: 'Kulkarni',
        mobileNumber: '+919822000101',
        joiningDate: '2026-12-01',
        designation: 'Tester',
        department: 'Procurement',
        primaryCenterId: tenantA.centerAId,
      },
    });
    assert.equal(empARes.status, 201, JSON.stringify(empARes.body));
    const empAId = empARes.body.data.id;

    const empBRes = await api('POST', '/api/v1/employees', {
      token: ownerB.token,
      body: {
        employeeCode: 'EMP-B01',
        firstName: 'Suresh',
        lastName: 'Patil',
        mobileNumber: '+919822000202',
        joiningDate: '2026-12-01',
        designation: 'Supervisor',
        department: 'Procurement',
        primaryCenterId: tenantB.centerAId,
      },
    });
    assert.equal(empBRes.status, 201, JSON.stringify(empBRes.body));
    const empBId = empBRes.body.data.id;

    // 2. Tenant A lists employees -> sees ONLY EMP-A01
    const listA = await api('GET', '/api/v1/employees', { token: ownerA.token });
    assert.equal(listA.status, 200);
    assert.equal(listA.body.data.employees.length, 1);
    assert.equal(listA.body.data.employees[0].id, empAId);

    // 3. Tenant A CANNOT read or update Tenant B employee
    const crossGet = await api('GET', `/api/v1/employees/${empBId}`, { token: ownerA.token });
    assert.equal(crossGet.status, 404);
    const crossUpd = await api('PUT', `/api/v1/employees/${empBId}`, {
      token: ownerA.token,
      body: { designation: 'Hacked' },
    });
    assert.equal(crossUpd.status, 404);

    // 4. Parameterized update handles SQL-like special characters safely
    const safeUpd = await api('PUT', `/api/v1/employees/${empAId}`, {
      token: ownerA.token,
      body: { lastName: "O'Brien; DROP TABLE employees;--" },
    });
    assert.equal(safeUpd.status, 200);
    assert.equal(safeUpd.body.data.lastName, "O'Brien; DROP TABLE employees;--");

    // 5. Attendance recording & isolation
    const attB = await api('POST', '/api/v1/attendance', {
      token: ownerB.token,
      body: {
        employeeId: empBId,
        centerId: tenantB.centerAId,
        attendanceDate: '2026-12-10',
        shiftType: 'MORNING',
        status: 'PRESENT',
      },
    });
    assert.equal(attB.status, 201, JSON.stringify(attB.body));

    const attA = await api('POST', '/api/v1/attendance', {
      token: ownerA.token,
      body: {
        employeeId: empAId,
        centerId: tenantA.centerAId,
        attendanceDate: '2026-12-10',
        shiftType: 'MORNING',
        status: 'PRESENT',
      },
    });
    assert.equal(attA.status, 201, JSON.stringify(attA.body));

    const crossAttList = await api('GET', `/api/v1/attendance?employeeId=${empBId}`, {
      token: ownerA.token,
    });
    assert.equal(crossAttList.status, 200);
    assert.equal(crossAttList.body.data.records.length, 0);

    const crossAttCorrect = await api('PUT', `/api/v1/attendance/${attB.body.data.id}/correct`, {
      token: ownerA.token,
      body: { status: 'ABSENT', reason: 'Unauthorized cross-tenant modification' },
    });
    assert.equal(crossAttCorrect.status, 404);

    // 6. Salary structure path/body employeeId mismatch rejected & cross-tenant rejected
    const mismatchSal = await api('POST', `/api/v1/employees/${empAId}/salary-structure`, {
      token: ownerA.token,
      body: {
        employeeId: empBId,
        calculationBasis: 'MONTHLY',
        baseSalary: 15000,
        effectiveFrom: '2026-12-01',
      },
    });
    assert.equal(mismatchSal.status, 400);
    assert.equal(mismatchSal.body?.error?.code, 'EMPLOYEE_ID_MISMATCH');

    const salA = await api('POST', `/api/v1/employees/${empAId}/salary-structure`, {
      token: ownerA.token,
      body: {
        employeeId: empAId,
        calculationBasis: 'MONTHLY',
        baseSalary: 15500,
        effectiveFrom: '2026-12-01',
      },
    });
    assert.equal(salA.status, 201, JSON.stringify(salA.body));

    const crossSal = await api('GET', `/api/v1/employees/${empAId}/salary-structure`, {
      token: ownerB.token,
    });
    assert.equal(crossSal.status, 404);

    // 7. Advance request + approve in Tenant A
    const advA = await api('POST', `/api/v1/employees/${empAId}/advances`, {
      token: ownerA.token,
      body: {
        employeeId: empAId,
        amount: 1000,
        monthlyInstallment: 250.5,
        reason: 'Festival advance request',
      },
    });
    assert.equal(advA.status, 201, JSON.stringify(advA.body));
    const approveAdv = await api('POST', `/api/v1/employees/advances/${advA.body.data.id}/approve`, {
      token: checkerA.token,
      body: { status: 'APPROVED' },
    });
    assert.equal(approveAdv.status, 200, JSON.stringify(approveAdv.body));

    // Tenant B cannot approve Tenant A advance
    const crossAdv = await api('POST', `/api/v1/employees/advances/${advA.body.data.id}/approve`, {
      token: ownerB.token,
      body: { status: 'REJECTED' },
    });
    assert.equal(crossAdv.status, 404);

    // 8. Payroll lifecycle in Tenant A (duplicate prevented, advance recovered accurately, cross-tenant blocked)
    const runA = await api('POST', '/api/v1/payroll', {
      token: ownerA.token,
      body: { centerId: tenantA.centerAId, year: 2026, month: 12 },
    });
    assert.equal(runA.status, 201, JSON.stringify(runA.body));
    const runAId = runA.body.data.id;

    // Duplicate payroll run for same period blocked
    const dupRun = await api('POST', '/api/v1/payroll', {
      token: ownerA.token,
      body: { centerId: tenantA.centerAId, year: 2026, month: 12 },
    });
    assert.equal(dupRun.status, 409);

    const calcA = await api('POST', `/api/v1/payroll/${runAId}/calculate`, { token: ownerA.token });
    assert.equal(calcA.status, 200, JSON.stringify(calcA.body));

    // Cross-tenant payroll access blocked
    const crossRunGet = await api('GET', `/api/v1/payroll/${runAId}`, { token: ownerB.token });
    assert.equal(crossRunGet.status, 404);
    const crossRunApprove = await api('POST', `/api/v1/payroll/${runAId}/approve`, {
      token: ownerB.token,
      body: { action: 'APPROVE' },
    });
    assert.equal(crossRunApprove.status, 404);

    const approveA = await api('POST', `/api/v1/payroll/${runAId}/approve`, {
      token: checkerA.token,
      body: { action: 'APPROVE' },
    });
    assert.equal(approveA.status, 200, JSON.stringify(approveA.body));

    const finalizeA = await api('POST', `/api/v1/payroll/${runAId}/finalize`, {
      token: ownerA.token,
      body: { notes: 'December close' },
    });
    assert.equal(finalizeA.status, 200, JSON.stringify(finalizeA.body));

    const detailA = await api('GET', `/api/v1/payroll/${runAId}`, { token: ownerA.token });
    assert.equal(detailA.status, 200);
    const payslipA = detailA.body.data.payslips[0];
    assert.ok(payslipA);
    assert.equal(Number(payslipA.advanceRecovery), 250.5);

    const crossPayslip = await api('GET', `/api/v1/payroll/payslips/${payslipA.id}`, {
      token: ownerB.token,
    });
    assert.equal(crossPayslip.status, 404);

    // Record payment once succeeds; duplicate payment blocked
    const pay1 = await api('POST', '/api/v1/payroll/payments', {
      token: ownerA.token,
      body: {
        payrollRunId: runAId,
        payslipId: payslipA.id,
        employeeId: empAId,
        amount: Number(payslipA.netSalary),
        paymentMethod: 'BANK_TRANSFER',
      },
    });
    assert.equal(pay1.status, 201, JSON.stringify(pay1.body));

    const pay2 = await api('POST', '/api/v1/payroll/payments', {
      token: ownerA.token,
      body: {
        payrollRunId: runAId,
        payslipId: payslipA.id,
        employeeId: empAId,
        amount: Number(payslipA.netSalary),
        paymentMethod: 'BANK_TRANSFER',
      },
    });
    assert.equal(pay2.status, 409);
  });

  it('prevents cross-tenant Farmer Passbook & Ledger access on both HTTP routes and LedgerController', async () => {
    // Tenant A can read Tenant A farmer entries
    const ownEntries = await api('GET', `/api/v1/ledger/entries?customerId=${farmerA.customerId}`, {
      token: ownerA.token,
    });
    assert.equal(ownEntries.status, 200, JSON.stringify(ownEntries.body));

    // Tenant A cannot read Tenant B farmer entries or balance summary
    const crossEntries = await api('GET', `/api/v1/ledger/entries?customerId=${farmerB.customerId}`, {
      token: ownerA.token,
    });
    assert.ok([403, 404].includes(crossEntries.status), `Expected 403/404, got ${crossEntries.status}`);

    const crossSummary = await api('GET', `/api/v1/ledger/accounts/${farmerB.customerId}`, {
      token: ownerA.token,
    });
    assert.ok([403, 404].includes(crossSummary.status), `Expected 403/404, got ${crossSummary.status}`);

    // Direct controller check for LedgerController.getFarmerPassbookEntries
    const captureController = async (req) => {
      let capturedStatus = 200;
      let capturedBody = null;
      let capturedErr = null;
      const res = {
        status(code) {
          capturedStatus = code;
          return this;
        },
        json(payload) {
          capturedBody = payload;
          return this;
        },
      };
      await LedgerController.getFarmerPassbookEntries(req, res, (err) => {
        capturedErr = err;
      });
      return { status: capturedStatus, body: capturedBody, err: capturedErr };
    };

    const okCtrl = await captureController({
      auth: {
        userId: ownerA.userId,
        organizationId: tenantA.orgId,
        role: 'DAIRY_OWNER',
        actorType: 'STAFF',
        centerIds: [tenantA.centerAId],
      },
      query: { customerId: farmerA.customerId },
      params: {},
    });
    assert.equal(okCtrl.err, null);
    assert.equal(okCtrl.body?.data?.length, 1);
    assert.equal(okCtrl.body.data[0].description, 'Alpha Milk Credit');

    const crossCtrl = await captureController({
      auth: {
        userId: ownerA.userId,
        organizationId: tenantA.orgId,
        role: 'DAIRY_OWNER',
        actorType: 'STAFF',
        centerIds: [tenantA.centerAId],
      },
      query: { customerId: farmerB.customerId },
      params: {},
    });
    assert.ok(crossCtrl.err);
    assert.equal(crossCtrl.err.code, 'CUSTOMER_NOT_FOUND');
  });
});
