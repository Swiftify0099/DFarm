// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

const authState = {
  user: {
    id: 'owner-1',
    mobileNumber: '+919999999999',
    fullName: 'Priya Deshmukh',
    dairyId: 'dairy-uuid-1111',
    dairyName: 'Sahyadri Cooperative Dairy',
    dairyCode: 'SAHY-01',
    isPrimaryAdmin: true,
    role: 'DAIRY_OWNER' as string,
    permissions: [
      'bonus:read',
      'bonus:manage',
      'bonus:approve',
      'bonus:post',
      'reports:dairy_read',
      'billing:read',
      'ledger:read',
    ],
    lastLoginAt: new Date().toISOString(),
    sessionToken: 'tok-owner',
  },
  isAuthenticated: true,
  isFarmer: false,
  timezone: 'Asia/Kolkata',
  serverBusinessDate: '2026-12-10',
  hasPermission: (perm: string) => authState.user.permissions.includes(perm),
}

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => authState,
  formatDateInTz: (v: string) => v || '2026-12-10',
}))

import { I18nProvider } from '@/i18n/I18nContext'
import { AnnualBonusManagement } from '@/pages/bonus/AnnualBonusManagement'
import { FarmerPortal } from '@/pages/farmer/FarmerPortal'
import { ReportsHub } from '@/pages/reports/ReportsHub'
import { api } from '@/api'

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    </I18nProvider>
  )
}

const sampleScheme = {
  id: 'sch-1',
  organizationId: 'dairy-uuid-1111',
  periodId: 'per-1',
  schemeCode: 'BON-2026-001',
  name: 'FY 2026-27 Hybrid Quality Bonus',
  schemeType: 'ANNUAL_BONUS',
  periodType: 'ANNUAL',
  financialYear: '2026-27',
  startDate: '2026-04-01',
  endDate: '2027-03-31',
  milkCategoryFilter: 'ALL',
  calculationModel: 'HYBRID',
  ledgerTransactionType: 'CUSTOMER_INCENTIVE_CREDIT',
  fixedAmountPerFarmer: 100,
  ratePerLiter: 2,
  minAvgFat: 4.0,
  minAvgSnf: 8.5,
  qualityBonusPerLiter: 1,
  bonusPercentage: 0,
  minCollectionLiters: 50,
  minActiveDays: 5,
  minCollectionCount: 1,
  qualityGateMode: 'FULL_SCHEME_GATE',
  missingMeasurementPolicy: 'REJECT_IF_REQUIRED',
  roundingMode: 'ROUND_HALF_UP',
  version: 1,
  calculationRunNo: 1,
  status: 'REVIEWED',
  eligibleFarmersCount: 1,
  postedAllocationsCount: 0,
  failedAllocationsCount: 0,
  totalEstimatedPayout: 460,
  totalPostedAmount: 0,
  createdBy: 'acc-1',
  createdAt: '2026-12-10T10:00:00Z',
  updatedAt: '2026-12-10T10:00:00Z',
}

describe('Phase 2B Annual Bonus UI: Dashboard, Wizard, Workflow, Snapshot Audit, Farmer Portal & Reports', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    authState.isFarmer = false
    authState.user.role = 'DAIRY_OWNER'
    authState.user.permissions = [
      'bonus:read',
      'bonus:manage',
      'bonus:approve',
      'bonus:post',
      'reports:dairy_read',
      'billing:read',
      'ledger:read',
    ]
  })

  afterEach(() => {
    cleanup()
  })

  it('renders loading & error states cleanly when bonus backend fails', async () => {
    let rejectPromise!: (err: any) => void
    const pending = new Promise<any[]>((_resolve, reject) => {
      rejectPromise = reject
    })
    vi.spyOn(api.centers, 'getAll').mockResolvedValue([])
    vi.spyOn(api.bonus, 'listPeriods').mockResolvedValue([])
    vi.spyOn(api.bonus, 'getSummary').mockResolvedValue(null)
    vi.spyOn(api.bonus, 'listFailures').mockResolvedValue([])
    vi.spyOn(api.bonus, 'listSchemes').mockReturnValue(pending)

    renderWithProviders(<AnnualBonusManagement />)
    expect(screen.getByText(/Loading bonus schemes/i)).toBeInTheDocument()

    rejectPromise(new Error('Tenant DB connection timed out'))
    expect(await screen.findByText(/Failed to load bonus schemes/i)).toBeInTheDocument()
    expect(screen.getByText(/Tenant DB connection timed out/i)).toBeInTheDocument()
  })

  it('supports Multi-Step Wizard, Snapshot Reproduction Modal, Maker-Checker Approve & Period Closure', async () => {
    vi.spyOn(api.centers, 'getAll').mockResolvedValue([{ id: 'cen-1', code: 'C1', name: 'Center Alpha' }])
    vi.spyOn(api.bonus, 'listPeriods').mockResolvedValue([
      {
        id: 'per-1',
        organizationId: 'dairy-uuid-1111',
        periodCode: 'FY2627-BON',
        name: 'FY 2026-27 Cycle',
        periodType: 'ANNUAL',
        financialYear: '2026-27',
        startDate: '2026-04-01',
        endDate: '2027-03-31',
        status: 'OPEN',
        createdBy: 'owner-1',
        schemeCount: 1,
        postedExpense: 0,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ] as any)
    vi.spyOn(api.bonus, 'getSummary').mockResolvedValue({
      summary: {
        schemeCount: 1,
        draftOrPreviewCount: 0,
        pendingApprovalCount: 1,
        approvedUnpostedCount: 0,
        postedSchemeCount: 0,
        reversedSchemeCount: 0,
        totalEstimated: 460,
        totalPosted: 0,
        totalReversed: 0,
        postingFailuresCount: 0,
        unresolvedFailuresCount: 0,
      },
      byPeriod: [
        {
          financialYear: '2026-27',
          periodType: 'ANNUAL',
          startDate: '2026-04-01',
          endDate: '2027-03-31',
          schemeCount: 1,
          totalEstimated: 460,
          totalPosted: 0,
          totalReversed: 0,
        },
      ],
      byCenter: [
        {
          centerId: 'cen-1',
          centerName: 'Center Alpha',
          financialYear: '2026-27',
          schemesCount: 1,
          eligibleAllocationsCount: 1,
          postedAllocationsCount: 0,
          failedAllocationsCount: 0,
          reversedAllocationsCount: 0,
          totalAllocatedAmount: 460,
          totalPostedAmount: 0,
          totalReversedAmount: 0,
        },
      ],
      schemes: [sampleScheme],
      postingFailures: [],
    } as any)
    vi.spyOn(api.bonus, 'listFailures').mockResolvedValue([])
    vi.spyOn(api.bonus, 'listSchemes').mockResolvedValue([sampleScheme] as any)
    vi.spyOn(api.bonus, 'getDetail').mockResolvedValue({
      scheme: sampleScheme,
      eligibilityRules: [],
      allocations: [
        {
          id: 'alloc-1',
          schemeId: 'sch-1',
          customerId: 'cust-1',
          farmerCode: 'B-101',
          customerName: 'Ramesh Shinde',
          centerName: 'Center Alpha',
          calculationRunNo: 1,
          totalLiters: 120,
          cowLiters: 120,
          buffaloLiters: 0,
          activeDays: 2,
          collectionCount: 2,
          eligibleMilkAmount: 6000,
          avgFat: 4.4,
          avgSnf: 8.6,
          missingFatCount: 0,
          missingSnfCount: 0,
          invalidMeasurementCount: 0,
          qualityBasis: 'FAT 4.4% / SNF 8.6%',
          appliedRatePerLiter: 2,
          appliedPercentage: 0,
          appliedFixedAmount: 100,
          fixedComponent: 100,
          volumeComponent: 240,
          qualityComponent: 120,
          percentageComponent: 0,
          calculatedAmount: 460,
          adjustedAmount: 0,
          finalBonusAmount: 460,
          isEligible: true,
          postingAttempts: 0,
          isSnapshotLocked: false,
          payoutStatus: 'REVIEWED',
        },
        {
          id: 'alloc-2',
          schemeId: 'sch-1',
          customerId: 'cust-2',
          farmerCode: 'B-102',
          customerName: 'Kavita Missing',
          centerName: 'Center Alpha',
          calculationRunNo: 1,
          totalLiters: 60,
          cowLiters: 60,
          buffaloLiters: 0,
          activeDays: 1,
          collectionCount: 1,
          eligibleMilkAmount: 2700,
          avgFat: 4.4,
          avgSnf: null,
          missingFatCount: 0,
          missingSnfCount: 1,
          invalidMeasurementCount: 0,
          qualityBasis: 'FAT 4.4% / SNF —',
          appliedRatePerLiter: 2,
          appliedPercentage: 0,
          appliedFixedAmount: 0,
          fixedComponent: 0,
          volumeComponent: 0,
          qualityComponent: 0,
          percentageComponent: 0,
          calculatedAmount: 0,
          adjustedAmount: 0,
          finalBonusAmount: 0,
          isEligible: false,
          ineligibilityReason: '1 pour missing SNF% measurement required by quality gate',
          postingAttempts: 0,
          isSnapshotLocked: false,
          payoutStatus: 'INELIGIBLE',
        },
      ],
      approvals: [],
      postingFailures: [],
    })
    const verifySpy = vi.spyOn(api.bonus, 'verifyAllocationSnapshot').mockResolvedValue({
      snapshot: {
        snapshotHash: 'abcdef1234567890',
        calculationRunNo: 1,
        snapshotPhase: 'PREVIEW',
        customerSnapshot: { fullName: 'Ramesh Shinde', farmerCode: 'B-101', centerName: 'Center Alpha' },
      },
      matchesSnapshotHash: true,
      matchesStoredAmount: true,
      reproducedAmount: 460,
      reproducedFormulaSummary: 'Fixed ₹100.00 + Volume ₹240.00 + Quality ₹120.00',
    })
    const approveSpy = vi.spyOn(api.bonus, 'approve').mockResolvedValue({
      scheme: { ...sampleScheme, status: 'APPROVED' },
      allocations: [],
      approvals: [],
      postingFailures: [],
    })
    const closePeriodSpy = vi.spyOn(api.bonus, 'closePeriod').mockResolvedValue({
      id: 'per-1',
      periodCode: 'FY2627-BON',
      status: 'CLOSED',
    })
    const createSchemeSpy = vi.spyOn(api.bonus, 'createScheme').mockResolvedValue({
      scheme: { ...sampleScheme, id: 'sch-2', schemeCode: 'BON-2026-002', name: 'Diwali Cow Slab' },
      allocations: [],
      approvals: [],
      postingFailures: [],
    })

    renderWithProviders(<AnnualBonusManagement />)
    const schemeCard = await screen.findByText(/FY 2026-27 Hybrid Quality Bonus/i)
    fireEvent.click(schemeCard)

    expect(await screen.findByText(/Ramesh Shinde/i)).toBeInTheDocument()
    expect(screen.getByText(/1 pour missing SNF% measurement/i)).toBeInTheDocument()

    // Snapshot verification modal
    const snapButtons = screen.getAllByRole('button', { name: /Snapshot/i })
    fireEvent.click(snapButtons[0])
    await waitFor(() => expect(verifySpy).toHaveBeenCalledWith('sch-1', 'alloc-1'))
    expect(await screen.findByText(/EXACT MATCH VERIFIED/i)).toBeInTheDocument()

    // Approve scheme with modal (no window.prompt)
    fireEvent.click(screen.getByRole('button', { name: /Approve Scheme/i }))
    const overrideInput = await screen.findByPlaceholderText(/Required \(>=5 chars\)/i)
    fireEvent.change(overrideInput, { target: { value: 'Owner annual board resolution' } })
    fireEvent.click(screen.getByRole('button', { name: /Confirm Action/i }))
    await waitFor(() =>
      expect(approveSpy).toHaveBeenCalledWith('sch-1', {
        approvalNotes: undefined,
        makerCheckerOverrideReason: 'Owner annual board resolution',
      })
    )

    // Multi-step Create Scheme Wizard flow
    fireEvent.click(screen.getByRole('button', { name: /New Bonus Scheme/i }))
    const nameInput = await screen.findByPlaceholderText(/Diwali Producer Bonus/i)
    fireEvent.change(nameInput, { target: { value: 'Diwali Cow Slab' } })
    fireEvent.click(screen.getByRole('button', { name: /Next Step/i }))
    fireEvent.click(screen.getByRole('button', { name: /Next Step/i }))
    fireEvent.click(screen.getByRole('button', { name: /Create Scheme/i }))
    await waitFor(() =>
      expect(createSchemeSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Diwali Cow Slab',
          calculationModel: 'HYBRID',
          autoCalculate: true,
        })
      )
    )

    // Switch to Cycles & Close Period
    fireEvent.click(screen.getByRole('button', { name: /Bonus Cycles & Closure/i }))
    const closeBtn = await screen.findByRole('button', { name: /Close Period/i })
    fireEvent.click(closeBtn)
    fireEvent.click(await screen.findByRole('button', { name: /^Confirm$/i }))
    await waitFor(() => expect(closePeriodSpy).toHaveBeenCalledWith('per-1', undefined))
  })

  it('FarmerPortal displays annual bonus statement basis, explanation & triggers PDF download', async () => {
    authState.isFarmer = true
    authState.user.role = 'FARMER_CUSTOMER' as any
    authState.user.permissions = ['bonus:read', 'ledger:read']

    vi.spyOn(api.collections, 'getFarmerHistory').mockResolvedValue([])
    vi.spyOn(api.ledger, 'getCustomerSummary').mockResolvedValue({ currentBalance: 500 } as any)
    vi.spyOn(api.ledger, 'getEntries').mockResolvedValue([])
    vi.spyOn(api.advances, 'list').mockResolvedValue([])
    vi.spyOn(api.billing, 'getBills').mockResolvedValue([])
    vi.spyOn(api.bonus, 'listMyStatements').mockResolvedValue([
      {
        id: 'alloc-f1',
        schemeId: 'sch-1',
        schemeCode: 'BON-2026-001',
        schemeName: 'Diwali Loyalty Bonus',
        financialYear: '2026-27',
        startDate: '2026-04-01',
        endDate: '2027-03-31',
        calculationModel: 'HYBRID',
        totalLiters: 120,
        cowLiters: 120,
        buffaloLiters: 0,
        activeDays: 18,
        avgFat: 4.4,
        avgSnf: 8.6,
        qualityBasis: 'FAT 4.4% / SNF 8.6%',
        finalBonusAmount: 500,
        payoutStatus: 'POSTED',
        ledgerTransactionId: 'txn-1234567890',
        explanationText: 'Credited ₹500.00 across 120.00 L (18 active days). Fixed ₹100 + Volume ₹240 + Quality ₹160.',
      },
    ])
    const pdfSpy = vi.spyOn(api.bonus, 'downloadStatementPdf').mockResolvedValue(undefined)

    renderWithProviders(<FarmerPortal initialSection="BONUS" />)
    expect(await screen.findByText(/Diwali Loyalty Bonus/i)).toBeInTheDocument()
    expect(screen.getByText(/Credited ₹500\.00 across 120\.00 L/i)).toBeInTheDocument()

    const pdfBtn = screen.getByRole('button', { name: /Download \/ Print PDF Statement/i })
    fireEvent.click(pdfBtn)
    await waitFor(() => expect(pdfSpy).toHaveBeenCalledWith('alloc-f1', 'BON-2026-001'))
  })

  it('ReportsHub Report #21 displays Period-Wise, Center-Wise, Failures & Reversed Bonus Totals', async () => {
    vi.spyOn(api.reports, 'getProfitLoss').mockResolvedValue({
      summary: { totalRevenue: 0, totalDirectCosts: 0, totalOperatingExpenses: 0, grossMargin: 0, netProfit: 0 },
      completeness: 'COMPLETE',
      completenessWarnings: [],
      settlements: { farmerPayoutsSettled: 0, farmerPayoutsInFlight: 0 },
    } as any)
    vi.spyOn(api.reports, 'getOperatingExpenses').mockResolvedValue({ data: [] } as any)
    vi.spyOn(api.collections, 'getTransactions').mockResolvedValue([])
    vi.spyOn(api.collections, 'getSessions').mockResolvedValue([])
    vi.spyOn(api.customers, 'getAll').mockResolvedValue([])
    vi.spyOn(api.billing, 'getBills').mockResolvedValue([])
    vi.spyOn(api.feed, 'getProducts').mockResolvedValue([])
    vi.spyOn(api.feed, 'getSales').mockResolvedValue([])
    vi.spyOn(api.payments, 'getAll').mockResolvedValue([])
    vi.spyOn(api.devices, 'getAll').mockResolvedValue([])
    vi.spyOn(api.ledger, 'getEntries').mockResolvedValue([])
    vi.spyOn(api.reports, 'getBonus').mockResolvedValue({
      summary: {
        schemeCount: 2,
        pendingApprovalCount: 1,
        totalEstimated: 1500,
        totalPosted: 800,
        totalReversed: 200,
        unresolvedFailuresCount: 1,
      },
      byPeriod: [
        {
          financialYear: '2026-27',
          periodType: 'ANNUAL',
          startDate: '2026-04-01',
          endDate: '2027-03-31',
          schemeCount: 2,
          totalEstimated: 1500,
          totalPosted: 800,
          totalReversed: 200,
        },
      ],
      byCenter: [
        {
          centerId: 'cen-1',
          centerName: 'Center Alpha',
          financialYear: '2026-27',
          eligibleAllocationsCount: 4,
          postedAllocationsCount: 3,
          failedAllocationsCount: 1,
          totalPostedAmount: 800,
          totalReversedAmount: 200,
        },
      ],
      schemes: [sampleScheme],
      postingFailures: [
        {
          id: 'fail-1',
          customerName: 'Inactive Farmer',
          farmerCode: 'F-999',
          errorCode: 'INACTIVE_OR_DELETED_CUSTOMER',
          errorMessage: 'Farmer is inactive at posting time.',
          resolvedAt: null,
        },
      ],
    })

    renderWithProviders(<ReportsHub />)
    const selectEl = await screen.findByRole('combobox')
    fireEvent.change(selectEl, { target: { value: '21' } })

    expect(await screen.findByText(/Period-Wise Bonus Expense/i)).toBeInTheDocument()
    expect(screen.getByText(/Center-Wise Bonus Breakdown/i)).toBeInTheDocument()
    expect(screen.getByText(/INACTIVE_OR_DELETED_CUSTOMER/i)).toBeInTheDocument()
    expect(screen.getByText(/Reversed Totals/i)).toBeInTheDocument()
  })
})
