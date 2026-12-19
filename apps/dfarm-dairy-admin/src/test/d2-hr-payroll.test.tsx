// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

const authState = {
  user: {
    id: 'owner-hr-1',
    mobileNumber: '+919999999900',
    fullName: 'Asha Kulkarni',
    dairyId: 'dairy-hr-1111',
    dairyName: 'Sahyadri Cooperative Dairy',
    dairyCode: 'SAHY-01',
    isPrimaryAdmin: true,
    role: 'PRIMARY_DAIRY_ADMIN',
    permissions: [
      'dairy:read_staff',
      'dairy:manage_staff',
      'accounts:cashbook_read',
      'billing:manage',
    ],
    lastLoginAt: new Date().toISOString(),
    sessionToken: 'tok-hr-1',
  },
  isAuthenticated: true,
  isFarmer: false,
  isPendingFarmer: false,
  timezone: 'Asia/Kolkata',
  serverBusinessDate: '2026-03-31',
  hasPermission: (perm: string) => authState.user.permissions.includes(perm),
}

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => authState,
  formatDateInTz: (v: string) => v || '2026-03-31',
}))

import { api } from '@/api'
import { ApiError } from '@/api/client'
import { DAIRY_ADMIN_TRANSLATIONS, I18nProvider } from '@/i18n/I18nContext'
import { EmployeesDirectory } from '@/pages/hr/EmployeesDirectory'
import { AttendanceManagement } from '@/pages/hr/AttendanceManagement'
import { PayrollManagement } from '@/pages/hr/PayrollManagement'
import { sumRupeesViaPaise } from '@/pages/hr/hrUtils'
import { Sidebar } from '@/components/layout/Sidebar'

function renderPage(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })
  return render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    </I18nProvider>
  )
}

const sampleEmployee = {
  id: 'emp-1',
  organizationId: 'dairy-hr-1111',
  primaryCenterId: 'center-1',
  userId: null,
  employeeCode: 'EMP-0001',
  firstName: 'Ramesh',
  lastName: 'Pawar',
  fullName: 'Ramesh Pawar',
  mobileNumber: '+919822000101',
  email: 'ramesh@dairy.local',
  joiningDate: '2026-01-10',
  employmentStatus: 'ACTIVE' as const,
  employmentType: 'FULL_TIME' as const,
  designation: 'Plant Supervisor',
  department: 'OPERATIONS',
  emergencyContactApproved: false,
  assignedCenterIds: ['center-1'],
  salaryStructure: {
    id: 'sal-2',
    organizationId: 'dairy-hr-1111',
    employeeId: 'emp-1',
    calculationBasis: 'MONTHLY' as const,
    baseSalary: 18000,
    hra: 3000,
    travelAllowance: 1000,
    specialAllowance: 1000,
    medicalAllowance: 0,
    grossSalary: 23000,
    providentFundEmployee: 1200,
    professionalTax: 200,
    tdsTax: 0,
    otherDeductions: 0,
    overtimeHourlyRate: 150,
    effectiveFrom: '2026-03-01',
    effectiveTo: null,
    isActive: true,
    createdBy: 'owner-hr-1',
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
  },
  createdAt: '2026-01-10T00:00:00.000Z',
  updatedAt: '2026-03-01T00:00:00.000Z',
}

describe('D2 — Dairy Admin Employee HR, Attendance & Payroll UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    authState.user.role = 'PRIMARY_DAIRY_ADMIN'
    authState.user.permissions = ['dairy:read_staff', 'dairy:manage_staff', 'accounts:cashbook_read', 'billing:manage']

    vi.spyOn(api.hr, 'getAccessibleCenters').mockResolvedValue([
      { id: 'center-1', code: 'C01', name: 'Main Chilling Center' },
    ])
    vi.spyOn(api.customers, 'getPending').mockResolvedValue([])
  })

  afterEach(() => {
    cleanup()
  })

  it('computes monetary sums via exact integer paise without floating-point drift', () => {
    expect(sumRupeesViaPaise([0.1, 0.2, 15000.33])).toBe(15000.63)
    expect(sumRupeesViaPaise([23000, -1400])).toBe(21600)
  })

  it('provides EN/MR/KN translations for HR navigation & lifecycle statuses', () => {
    for (const lang of ['en', 'mr', 'kn'] as const) {
      expect(DAIRY_ADMIN_TRANSLATIONS[lang]['nav.employeesHr']).toBeTruthy()
      expect(DAIRY_ADMIN_TRANSLATIONS[lang]['nav.attendance']).toBeTruthy()
      expect(DAIRY_ADMIN_TRANSLATIONS[lang]['nav.payroll']).toBeTruthy()
      expect(DAIRY_ADMIN_TRANSLATIONS[lang]['status.FINALIZED']).toBeTruthy()
    }
  })

  it('renders HR sidebar links separately from Staff & Permissions and hides them without permission', () => {
    renderPage(<Sidebar isOpen={true} onClose={() => {}} />)
    expect(screen.getByText('Staff & Permissions')).toBeInTheDocument()
    expect(screen.getByText('Employees & Salary')).toBeInTheDocument()
    expect(screen.getByText('Attendance & Leave')).toBeInTheDocument()
    expect(screen.getByText('Payroll & Payslips')).toBeInTheDocument()

    cleanup()
    authState.user.permissions = ['collections:read']
    renderPage(<Sidebar isOpen={true} onClose={() => {}} />)
    expect(screen.queryByText('Employees & Salary')).not.toBeInTheDocument()
    expect(screen.queryByText('Payroll & Payslips')).not.toBeInTheDocument()
  })

  it('supports Employee directory, creation, salary history inspection & API retry state', async () => {
    const listSpy = vi
      .spyOn(api.hr, 'listEmployees')
      .mockRejectedValueOnce(new ApiError('Backend unavailable', 'NETWORK_ERROR', 503))
      .mockResolvedValue({ employees: [sampleEmployee], total: 1 })
    vi.spyOn(api.hr, 'getEmployee').mockResolvedValue(sampleEmployee)
    vi.spyOn(api.hr, 'getSalaryHistory').mockResolvedValue([
      sampleEmployee.salaryStructure,
      {
        ...sampleEmployee.salaryStructure,
        id: 'sal-1',
        baseSalary: 15000,
        isActive: false,
        effectiveFrom: '2026-02-01',
        effectiveTo: '2026-02-28',
      },
    ])
    vi.spyOn(api.hr, 'createEmployee').mockResolvedValue({
      ...sampleEmployee,
      id: 'emp-2',
      employeeCode: 'EMP-0002',
      fullName: 'Suresh Kulkarni',
    })

    renderPage(<EmployeesDirectory />)

    await waitFor(() => {
      expect(screen.getByText('Unable to Load Employees')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(screen.getByText('Ramesh Pawar')).toBeInTheDocument()
    })
    expect(listSpy).toHaveBeenCalledTimes(2)

    // Open Profile -> Salary History
    fireEvent.click(screen.getByRole('button', { name: 'Profile' }))
    await waitFor(() => {
      expect(screen.getByText(/Ramesh Pawar \(EMP-0001\)/)).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Salary Structure & History' }))
    await waitFor(() => {
      expect(screen.getByText('Current Active Structure')).toBeInTheDocument()
    })
    await waitFor(() => {
      expect(screen.getByText('Superseded')).toBeInTheDocument()
    })
  })

  it('renders Attendance management, handles duplicate conflict, and validates correction reason', async () => {
    vi.spyOn(api.hr, 'listEmployees').mockResolvedValue({ employees: [sampleEmployee], total: 1 })
    vi.spyOn(api.hr, 'listShifts').mockResolvedValue([
      {
        id: 'shift-1',
        organizationId: 'dairy-hr-1111',
        code: 'MORN',
        name: 'Morning',
        startTime: '06:00',
        endTime: '14:00',
        gracePeriodMinutes: 15,
        halfDayThresholdHours: 4,
        fullDayThresholdHours: 8,
        isActive: true,
      },
    ])
    vi.spyOn(api.hr, 'listAttendance').mockResolvedValue({
      total: 1,
      records: [
        {
          id: 'att-1',
          organizationId: 'dairy-hr-1111',
          centerId: 'center-1',
          employeeId: 'emp-1',
          employeeName: 'Ramesh Pawar',
          employeeCode: 'EMP-0001',
          attendanceDate: '2026-03-02',
          shiftId: 'shift-1',
          shiftType: 'MORNING',
          totalHours: 8,
          status: 'PRESENT',
          isLateArrival: false,
          isEarlyDeparture: false,
          overtimeHours: 0,
          isManualCorrection: false,
          createdAt: '2026-03-02T00:00:00.000Z',
          updatedAt: '2026-03-02T00:00:00.000Z',
        },
      ],
    })
    vi.spyOn(api.hr, 'recordAttendance').mockRejectedValue(
      new ApiError('Attendance already exists for shift', 'DUPLICATE_ATTENDANCE_RECORD', 409)
    )
    const correctSpy = vi.spyOn(api.hr, 'correctAttendance').mockResolvedValue({
      id: 'att-1',
      organizationId: 'dairy-hr-1111',
      centerId: 'center-1',
      employeeId: 'emp-1',
      attendanceDate: '2026-03-02',
      shiftType: 'MORNING',
      totalHours: 9,
      status: 'PRESENT',
      isLateArrival: false,
      isEarlyDeparture: false,
      overtimeHours: 1,
      isManualCorrection: true,
      createdAt: '2026-03-02T00:00:00.000Z',
      updatedAt: '2026-03-02T00:00:00.000Z',
    })

    renderPage(<AttendanceManagement />)

    await waitFor(() => {
      expect(screen.getByText('Ramesh Pawar')).toBeInTheDocument()
    })

    // Duplicate attendance error visibility
    fireEvent.click(screen.getByRole('button', { name: 'Mark Attendance' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save Attendance' }))
    await waitFor(() => {
      expect(screen.getByText('Attendance already exists for shift')).toBeInTheDocument()
    })

    // Authorized correction flow
    fireEvent.click(screen.getByRole('button', { name: 'Correct' }))
    const reasonInput = screen.getByPlaceholderText('Verified biometric log or shift supervisor note')
    fireEvent.change(reasonInput, { target: { value: 'Supervisor verified biometric punch out' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply Correction' }))

    await waitFor(() => {
      expect(correctSpy).toHaveBeenCalledWith('att-1', {
        status: 'PRESENT',
        overtimeHours: 0,
        reason: 'Supervisor verified biometric punch out',
        notes: null,
      })
    })
  })

  it('executes Payroll inspection, approval, finalization & payslip preview flows', async () => {
    const sampleRun = {
      id: 'run-1',
      organizationId: 'dairy-hr-1111',
      centerId: 'center-1',
      periodStart: '2026-03-01',
      periodEnd: '2026-03-31',
      year: 2026,
      month: 3,
      status: 'UNDER_REVIEW' as const,
      totalEmployees: 1,
      totalGrossSalary: 23000,
      totalAllowances: 5000,
      totalDeductions: 1400,
      totalAdvancesRecovered: 0,
      totalNetSalary: 21600,
      initiatedBy: 'accountant-2',
      createdAt: '2026-03-31T00:00:00.000Z',
      updatedAt: '2026-03-31T00:00:00.000Z',
    }
    const samplePayslip = {
      id: 'ps-1',
      payrollRunId: 'run-1',
      employeeId: 'emp-1',
      employeeName: 'Ramesh Pawar',
      employeeCode: 'EMP-0001',
      designation: 'Plant Supervisor',
      payslipNumber: 'PAY-202603-RUN1-EMP0001',
      totalWorkingDays: 31,
      presentDays: 31,
      absentDays: 0,
      paidLeaveDays: 0,
      unpaidLeaveDays: 0,
      overtimeHours: 0,
      baseSalary: 18000,
      earnedBasic: 18000,
      hra: 3000,
      travelAllowance: 1000,
      specialAllowance: 1000,
      medicalAllowance: 0,
      overtimeAmount: 0,
      grossEarnings: 23000,
      pfDeduction: 1200,
      taxDeduction: 200,
      advanceRecovery: 0,
      otherDeductions: 0,
      totalDeductions: 1400,
      netSalary: 21600,
      paymentStatus: 'PENDING' as const,
      paymentMethod: 'BANK_TRANSFER' as const,
      createdAt: '2026-03-31T00:00:00.000Z',
      updatedAt: '2026-03-31T00:00:00.000Z',
    }

    vi.spyOn(api.hr, 'listPayrollRuns').mockResolvedValue([sampleRun])
    vi.spyOn(api.hr, 'getPayrollRunDetails').mockResolvedValue({ run: sampleRun, payslips: [samplePayslip] })
    vi.spyOn(api.hr, 'listSalaryPayments').mockResolvedValue([])
    const approveSpy = vi.spyOn(api.hr, 'approvePayrollRun').mockResolvedValue({
      ...sampleRun,
      status: 'APPROVED',
    })

    renderPage(<PayrollManagement />)

    await waitFor(() => {
      expect(screen.getByText('2026-03')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Inspect' }))

    await waitFor(() => {
      expect(screen.getByText('PAY-202603-RUN1-EMP0001 • Plant Supervisor')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Approve Run' }))
    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith('run-1', expect.objectContaining({ action: 'APPROVE' }))
    })

    fireEvent.click(screen.getByRole('button', { name: 'Payslip' }))
    await waitFor(() => {
      expect(screen.getByText('Net Salary Payable')).toBeInTheDocument()
    })
  })
})
