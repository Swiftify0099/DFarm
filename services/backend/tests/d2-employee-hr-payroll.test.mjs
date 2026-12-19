import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api as http, seedIsolatedDairyTenant, tokenService } from './test-harness.mjs';

const { calculateEmployeeSalary } = await import('../dist/modules/employees/payroll-calculation.util.js');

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

async function seedActor(tenant, role, fullName) {
  const userId = crypto.randomUUID();
  const uname = `${role.toLowerCase()}-${userId.slice(0, 8)}`;
  const phone = `+9194${Math.floor(10000000 + Math.random() * 89999999)}`;

  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7, 'ACTIVE', NOW(), NOW());`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone, role]
  );
  await tenant.tenantDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE', NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone, role]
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
    role,
    actorType: 'STAFF',
    fullName,
    phoneNumber: phone,
  });

  return { userId, token, phone };
}

describe('D2 — Employee HR, Attendance, Salary History, Payroll & Disbursement APIs', () => {
  let tenantA;
  let primaryAdmin;
  let checkerOwner;
  let accountant;
  let operator;
  let employeeMonthly;
  let employeeDaily;
  let shiftId;

  before(async () => {
    tenantA = await seedIsolatedDairyTenant({ dairyCode: 'D2_HR_A', dairyName: 'D2 HR Dairy A' });
    primaryAdmin = await seedActor(tenantA, 'PRIMARY_DAIRY_ADMIN', 'Primary Dairy Admin');
    checkerOwner = await seedActor(tenantA, 'DAIRY_OWNER', 'Checker Owner');
    accountant = await seedActor(tenantA, 'ACCOUNTANT', 'Payroll Accountant');
    operator = await seedActor(tenantA, 'COLLECTION_OPERATOR', 'Collection Operator');
  });

  it('uses exact BigInt paise arithmetic for MONTHLY, DAILY_WAGE, and HOURLY basis calculations', () => {
    const monthly = calculateEmployeeSalary({
      calculationBasis: 'MONTHLY',
      baseSalary: 15000.33,
      hra: 3000.11,
      travelAllowance: 1000,
      specialAllowance: 500,
      medicalAllowance: 500,
      overtimeHourlyRate: 150,
      overtimeHours: 2.5,
      providentFund: 1800,
      tax: 200,
      otherDeductions: 100,
      totalWorkingDays: 30,
      presentDays: 29,
      paidLeaveDays: 1,
      activeAdvanceBalance: 1000,
      advanceMonthlyInstallment: 400,
    });
    assert.equal(monthly.grossEarnings, 20375.44);
    assert.equal(monthly.advanceRecovery, 400);
    assert.equal(monthly.totalDeductions, 2500);
    assert.equal(monthly.netSalary, 17875.44);

    const daily = calculateEmployeeSalary({
      calculationBasis: 'DAILY_WAGE',
      baseSalary: 550.25,
      hra: 0,
      travelAllowance: 0,
      specialAllowance: 0,
      medicalAllowance: 0,
      overtimeHourlyRate: 100,
      overtimeHours: 2,
      providentFund: 0,
      tax: 0,
      otherDeductions: 0,
      totalWorkingDays: 30,
      presentDays: 20,
      paidLeaveDays: 1,
      activeAdvanceBalance: 0,
      advanceMonthlyInstallment: 0,
    });
    assert.equal(daily.earnedBasic, 11555.25);
    assert.equal(daily.overtimeAmount, 200);
    assert.equal(daily.netSalary, 11755.25);

    const hourly = calculateEmployeeSalary({
      calculationBasis: 'HOURLY',
      baseSalary: 120.5,
      hra: 0,
      travelAllowance: 0,
      specialAllowance: 0,
      medicalAllowance: 0,
      overtimeHourlyRate: 180,
      overtimeHours: 1,
      workedHours: 100,
      providentFund: 0,
      tax: 0,
      otherDeductions: 0,
      totalWorkingDays: 30,
      presentDays: 12.5,
      paidLeaveDays: 0,
      activeAdvanceBalance: 0,
      advanceMonthlyInstallment: 0,
    });
    assert.equal(hourly.earnedBasic, 12050);
    assert.equal(hourly.netSalary, 12230);
  });

  it('allows PRIMARY_DAIRY_ADMIN to create employees, shifts, salary structures, and track salary history', async () => {
    const createMonthly = await api('post', '/api/v1/employees', {
      token: primaryAdmin.token,
      body: {
        firstName: 'Ramesh',
        lastName: 'Pawar',
        mobileNumber: '+919822000101',
        joiningDate: '2026-01-10',
        designation: 'Plant Supervisor',
        department: 'OPERATIONS',
        primaryCenterId: tenantA.centerAId,
      },
    });
    assert.equal(createMonthly.status, 201);
    employeeMonthly = createMonthly.body.data;

    const createDaily = await api('post', '/api/v1/employees', {
      token: primaryAdmin.token,
      body: {
        firstName: 'Suresh',
        lastName: 'Kulkarni',
        mobileNumber: '+919822000102',
        joiningDate: '2026-01-15',
        designation: 'Milk Handler',
        department: 'COLLECTION',
        primaryCenterId: tenantA.centerAId,
      },
    });
    assert.equal(createDaily.status, 201);
    employeeDaily = createDaily.body.data;

    const shiftRes = await api('post', '/api/v1/attendance/shifts', {
      token: primaryAdmin.token,
      body: {
        code: 'MORNING-A',
        name: 'Morning Shift',
        startTime: '06:00',
        endTime: '14:00',
        gracePeriodMinutes: 15,
        halfDayThresholdHours: 4,
        fullDayThresholdHours: 8,
      },
    });
    assert.equal(shiftRes.status, 201);
    shiftId = shiftRes.body.data.id;

    const sal1 = await api('post', `/api/v1/employees/${employeeMonthly.id}/salary-structure`, {
      token: accountant.token,
      body: {
        calculationBasis: 'MONTHLY',
        baseSalary: 15000,
        hra: 3000,
        travelAllowance: 1000,
        specialAllowance: 1000,
        medicalAllowance: 0,
        providentFundEmployee: 1200,
        professionalTax: 200,
        tdsTax: 0,
        otherDeductions: 0,
        overtimeHourlyRate: 150,
        effectiveFrom: '2026-02-01',
      },
    });
    assert.equal(sal1.status, 201);

    const sal2 = await api('post', `/api/v1/employees/${employeeMonthly.id}/salary-structure`, {
      token: primaryAdmin.token,
      body: {
        calculationBasis: 'MONTHLY',
        baseSalary: 18000,
        hra: 3000,
        travelAllowance: 1000,
        specialAllowance: 1000,
        medicalAllowance: 0,
        providentFundEmployee: 1200,
        professionalTax: 200,
        tdsTax: 0,
        otherDeductions: 0,
        overtimeHourlyRate: 150,
        effectiveFrom: '2026-03-01',
      },
    });
    assert.equal(sal2.status, 201);

    const histRes = await api('get', `/api/v1/employees/${employeeMonthly.id}/salary-history`, {
      token: primaryAdmin.token,
    });
    assert.equal(histRes.status, 200);
    assert.equal(histRes.body.data.length, 2);
    assert.equal(histRes.body.data[0].isActive, true);
    assert.equal(histRes.body.data[0].baseSalary, 18000);
    assert.equal(histRes.body.data[1].isActive, false);

    const salDaily = await api('post', `/api/v1/employees/${employeeDaily.id}/salary-structure`, {
      token: primaryAdmin.token,
      body: {
        calculationBasis: 'DAILY_WAGE',
        baseSalary: 600,
        hra: 0,
        travelAllowance: 0,
        specialAllowance: 0,
        medicalAllowance: 0,
        providentFundEmployee: 0,
        professionalTax: 0,
        tdsTax: 0,
        otherDeductions: 0,
        overtimeHourlyRate: 100,
        effectiveFrom: '2026-03-01',
      },
    });
    assert.equal(salDaily.status, 201);
  });

  it('prevents duplicate attendance overwrite, allows check-out completion, and records correction audits', async () => {
    const checkInRes = await api('post', '/api/v1/attendance', {
      token: primaryAdmin.token,
      body: {
        employeeId: employeeMonthly.id,
        centerId: tenantA.centerAId,
        attendanceDate: '2026-03-02',
        shiftId,
        shiftType: 'MORNING',
        checkInTime: '2026-03-02T06:00:00.000Z',
        status: 'PRESENT',
      },
    });
    assert.equal(checkInRes.status, 201);
    const attId = checkInRes.body.data.id;

    // Duplicate check-in for same employee + date + shift must return 409 Conflict
    const dupRes = await api('post', '/api/v1/attendance', {
      token: primaryAdmin.token,
      body: {
        employeeId: employeeMonthly.id,
        centerId: tenantA.centerAId,
        attendanceDate: '2026-03-02',
        shiftId,
        shiftType: 'MORNING',
        status: 'ABSENT',
      },
    });
    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.body.error.code, 'DUPLICATE_ATTENDANCE_RECORD');

    // Completing open check-out is allowed
    const checkOutRes = await api('post', '/api/v1/attendance', {
      token: primaryAdmin.token,
      body: {
        employeeId: employeeMonthly.id,
        centerId: tenantA.centerAId,
        attendanceDate: '2026-03-02',
        shiftId,
        shiftType: 'MORNING',
        checkOutTime: '2026-03-02T15:00:00.000Z',
        overtimeHours: 1,
      },
    });
    assert.equal(checkOutRes.status, 201);
    assert.equal(checkOutRes.body.data.totalHours, 9);

    // Authorized correction + audit trail retrieval
    const correctRes = await api('put', `/api/v1/attendance/${attId}/correct`, {
      token: primaryAdmin.token,
      body: {
        status: 'PRESENT',
        overtimeHours: 2,
        reason: 'Supervisor verified extra milk tanker unloading hour',
      },
    });
    assert.equal(correctRes.status, 200);
    assert.equal(correctRes.body.data.isManualCorrection, true);
    assert.equal(correctRes.body.data.overtimeHours, 2);

    const auditsRes = await api('get', `/api/v1/attendance/${attId}/audits`, {
      token: primaryAdmin.token,
    });
    assert.equal(auditsRes.status, 200);
    assert.equal(auditsRes.body.data.length, 1);
    assert.equal(auditsRes.body.data[0].reason, 'Supervisor verified extra milk tanker unloading hour');

    // Mark daily worker present 2 days
    for (const day of ['2026-03-02', '2026-03-03']) {
      const r = await api('post', '/api/v1/attendance', {
        token: primaryAdmin.token,
        body: {
          employeeId: employeeDaily.id,
          centerId: tenantA.centerAId,
          attendanceDate: day,
          shiftType: 'GENERAL',
          status: 'PRESENT',
        },
      });
      assert.equal(r.status, 201);
    }

    // Check RBAC enforcement for unprivileged COLLECTION_OPERATOR
    const forbiddenAtt = await api('post', '/api/v1/attendance', {
      token: operator.token,
      body: {
        employeeId: employeeDaily.id,
        centerId: tenantA.centerAId,
        attendanceDate: '2026-03-04',
        shiftType: 'GENERAL',
        status: 'PRESENT',
      },
    });
    assert.equal(forbiddenAtt.status, 403);
  });

  it('executes full payroll lifecycle, blocks finalized recalculation & duplicate payment, and exposes audit/payment logs', async () => {
    const initRes = await api('post', '/api/v1/payroll', {
      token: accountant.token,
      body: {
        year: 2026,
        month: 3,
        centerId: tenantA.centerAId,
        notes: 'March 2026 payroll',
      },
    });
    assert.equal(initRes.status, 201);
    const runId = initRes.body.data.id;

    // Duplicate payroll run for same period/center blocked
    const dupInit = await api('post', '/api/v1/payroll', {
      token: accountant.token,
      body: { year: 2026, month: 3, centerId: tenantA.centerAId },
    });
    assert.equal(dupInit.status, 409);

    const calcRes = await api('post', `/api/v1/payroll/${runId}/calculate`, {
      token: accountant.token,
    });
    assert.equal(calcRes.status, 200);
    assert.equal(calcRes.body.data.status, 'UNDER_REVIEW');
    assert.equal(calcRes.body.data.totalEmployees, 2);

    const detailRes = await api('get', `/api/v1/payroll/${runId}`, {
      token: accountant.token,
    });
    assert.equal(detailRes.status, 200);
    const dailyPayslip = detailRes.body.data.payslips.find((p) => p.employeeId === employeeDaily.id);
    assert.ok(dailyPayslip);
    // 2 present days * 600 daily wage = 1200 earned basic
    assert.equal(dailyPayslip.earnedBasic, 1200);
    assert.equal(dailyPayslip.netSalary, 1200);

    // Self-approval blocked (maker-checker)
    const selfApprove = await api('post', `/api/v1/payroll/${runId}/approve`, {
      token: accountant.token,
      body: { action: 'APPROVE' },
    });
    assert.equal(selfApprove.status, 403);

    // Different admin approves
    const approveRes = await api('post', `/api/v1/payroll/${runId}/approve`, {
      token: checkerOwner.token,
      body: { action: 'APPROVE', notes: 'Verified attendance & daily wage totals' },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.status, 'APPROVED');

    // Finalize run
    const finRes = await api('post', `/api/v1/payroll/${runId}/finalize`, {
      token: primaryAdmin.token,
      body: { notes: 'Locked for disbursement' },
    });
    assert.equal(finRes.status, 200);
    assert.equal(finRes.body.data.status, 'FINALIZED');

    // Recalculating a finalized run must be rejected
    const recalcFinal = await api('post', `/api/v1/payroll/${runId}/calculate`, {
      token: accountant.token,
    });
    assert.equal(recalcFinal.status, 409);

    // Pay daily worker's payslip
    const payRes = await api('post', '/api/v1/payroll/payments', {
      token: accountant.token,
      body: {
        payrollRunId: runId,
        payslipId: dailyPayslip.id,
        employeeId: employeeDaily.id,
        amount: dailyPayslip.netSalary,
        paymentMethod: 'BANK_TRANSFER',
        transactionId: 'UTR20260331001',
      },
    });
    assert.equal(payRes.status, 201);

    // Duplicate payment for already paid payslip must fail
    const dupPay = await api('post', '/api/v1/payroll/payments', {
      token: accountant.token,
      body: {
        payrollRunId: runId,
        payslipId: dailyPayslip.id,
        employeeId: employeeDaily.id,
        amount: dailyPayslip.netSalary,
        paymentMethod: 'BANK_TRANSFER',
      },
    });
    assert.equal(dupPay.status, 409);

    const paymentsList = await api('get', `/api/v1/payroll/payments?payrollRunId=${runId}`, {
      token: primaryAdmin.token,
    });
    assert.equal(paymentsList.status, 200);
    assert.equal(paymentsList.body.data.length, 1);
    assert.equal(paymentsList.body.data[0].transactionId, 'UTR20260331001');

    const auditList = await api('get', `/api/v1/payroll/${runId}/audits`, {
      token: primaryAdmin.token,
    });
    assert.equal(auditList.status, 200);
    assert.ok(auditList.body.data.length >= 2);
  });

  it('safely archives employees without deleting payroll history', async () => {
    const archiveRes = await api('delete', `/api/v1/employees/${employeeDaily.id}`, {
      token: primaryAdmin.token,
      body: { reason: 'Seasonal contract completed' },
    });
    assert.equal(archiveRes.status, 200);
    assert.equal(archiveRes.body.data.employmentStatus, 'INACTIVE');
    assert.ok(archiveRes.body.data.terminationDate);

    // Payments / payslips remain readable for archived employee
    const payments = await api('get', `/api/v1/payroll/payments?employeeId=${employeeDaily.id}`, {
      token: primaryAdmin.token,
    });
    assert.equal(payments.status, 200);
    assert.equal(payments.body.data.length, 1);
  });
});
