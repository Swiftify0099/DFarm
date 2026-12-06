// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

const mockUser = {
  id: 'admin-1',
  mobileNumber: '+919999999999',
  fullName: 'Ramesh Patel',
  dairyId: 'dairy-uuid-1111',
  dairyName: 'Shree Ganesh Dairy',
  dairyCode: 'SGD-01',
  isPrimaryAdmin: true,
  role: 'PRIMARY_DAIRY_ADMIN' as const,
  permissions: [
    'rate_charts:manage',
    'CREATE_RATE_CHART',
    'VIEW_RATE_CHARTS',
    'billing:manage',
    'reports:dairy_read',
  ],
  lastLoginAt: new Date().toISOString(),
  sessionToken: 'tok-1',
}

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isAuthenticated: true,
    timezone: 'Asia/Kolkata',
    serverBusinessDate: '2026-12-05',
    hasPermission: () => true,
  }),
  formatDateInTz: () => '2026-12-05',
}))

import { RateChartManagement } from '@/pages/rate-charts/RateChartManagement'
import { BillingManagement } from '@/pages/billing/BillingManagement'
import { ReportsHub } from '@/pages/reports/ReportsHub'
import { api } from '@/api'

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Dairy Admin Audit Problems 1-4 UI Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('P1: RateChartManagement shows all 3 management modes, displays real persisted cells, and supports Manual Matrix draft creation', async () => {
    vi.spyOn(api.centers, 'getAll').mockResolvedValue([])
    vi.spyOn(api.measurementConfig, 'get').mockResolvedValue({
      id: 'mc-1',
      organizationId: mockUser.dairyId,
      centerId: null,
      versionNumber: 1,
      isActive: true,
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: true,
      snfRequired: true,
      snfUsedForRate: true,
      degreeEnabled: false,
      degreeRequired: false,
      degreeUsedForRate: false,
      degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE',
      degreeUnit: 'CLR',
      pricingAxesMode: 'FAT_SNF',
      morningShiftStartHour: 4,
      morningShiftEndHour: 15,
    } as any)

    vi.spyOn(api.rateCharts, 'getAllWithMeta').mockResolvedValue({
      charts: [
        {
          id: 'rc-1',
          versionId: 'ver-1',
          title: 'Cow Persisted Matrix',
          name: 'Cow Persisted Matrix',
          milkCategory: 'COW',
          pricingType: 'GRID',
          axesMode: 'FAT_SNF',
          version: 1,
          status: 'PUBLISHED',
          lifecycleState: 'PUBLISHED',
          isActive: true,
          effectiveFrom: '2026-12-01',
          baseRate: 42,
          baseFat: 4.0,
          baseSnf: 8.5,
          minFat: 3.5,
          maxFat: 4.5,
          minSnf: 8.0,
          maxSnf: 9.0,
          fatFactor: null,
          snfFactor: null,
          cellCount: 2,
          cellsCount: 2,
          cells: [
            { fat: 3.5, snf: 8.5, ratePerLiter: 41.25 },
            { fat: 4.0, snf: 8.5, ratePerLiter: 46.8 },
          ],
        },
      ],
      meta: { canSelfApprove: true, otherCheckersCount: 0 },
    } as any)

    vi.spyOn(api.rateCharts, 'getCells').mockResolvedValue({
      success: true,
      data: {
        versionId: 'ver-1',
        axesMode: 'FAT_SNF',
        pricingType: 'GRID',
        totalCells: 2,
        cells: [
          { fat: 3.5, snf: 8.5, ratePerLiter: 41.25 },
          { fat: 4.0, snf: 8.5, ratePerLiter: 46.8 },
        ],
      },
    } as any)

    const createDraftSpy = vi.spyOn(api.rateCharts, 'createDraftVersion').mockResolvedValue({
      chartId: 'rc-2',
      versionId: 'ver-2',
      versionNumber: 1,
    } as any)

    renderWithProviders(<RateChartManagement />)

    // Verify all 4 modes are exposed clearly
    await waitFor(() => {
      expect(screen.getAllByText(/A\. Existing Rate Charts/i).length).toBeGreaterThan(0)
      expect(screen.getAllByText(/B\. Manual Matrix Editor/i).length).toBeGreaterThan(0)
      expect(screen.getAllByText(/C\. Vision OCR Import/i).length).toBeGreaterThan(0)
      expect(screen.getAllByText(/D\. Automatic Rate Chart Builder/i).length).toBeGreaterThan(0)
    })

    // Persisted rate chart shows View Matrix -> clicking loads real DB cells (46.80)
    await waitFor(() => {
      expect(screen.getAllByText(/Cow Persisted Matrix/i).length).toBeGreaterThan(0)
      expect(screen.getAllByRole('button', { name: /View Matrix/i }).length).toBeGreaterThan(0)
    })
    fireEvent.click(screen.getAllByRole('button', { name: /View Matrix/i })[0])
    await waitFor(() => {
      expect(screen.getAllByText(/46\.80/).length).toBeGreaterThan(0)
    })

    // Switch to Manual Matrix Editor mode
    fireEvent.click(screen.getByRole('button', { name: /B\. Manual Matrix Editor/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Save as Draft Version/i })).toBeTruthy()
    })
    expect(createDraftSpy).not.toHaveBeenCalled()
  })

  it('P1-Auto: RateChartManagement Automatic Rate Chart Builder generates cells and creates draft/published chart', async () => {
    vi.spyOn(api.centers, 'getAll').mockResolvedValue([])
    vi.spyOn(api.measurementConfig, 'get').mockResolvedValue({
      id: 'mc-1',
      organizationId: mockUser.dairyId,
      centerId: null,
      versionNumber: 1,
      isActive: true,
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: true,
      snfRequired: true,
      snfUsedForRate: true,
      degreeEnabled: false,
      degreeRequired: false,
      degreeUsedForRate: false,
      degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE',
      degreeUnit: 'CLR',
      pricingAxesMode: 'FAT_SNF',
      morningShiftStartHour: 4,
      morningShiftEndHour: 15,
    } as any)

    vi.spyOn(api.rateCharts, 'getAllWithMeta').mockResolvedValue({
      charts: [],
      meta: { canSelfApprove: true, otherCheckersCount: 0 },
    } as any)

    const createDraftSpy = vi.spyOn(api.rateCharts, 'createDraftVersion').mockResolvedValue({
      data: { chartId: 'rc-auto', versionId: 'ver-auto', versionNumber: 1 },
    } as any)
    const submitSpy = vi.spyOn(api.rateCharts, 'submitVersion').mockResolvedValue({ success: true } as any)
    const approveSpy = vi.spyOn(api.rateCharts, 'approveVersion').mockResolvedValue({ success: true } as any)
    const activateSpy = vi.spyOn(api.rateCharts, 'activateVersion').mockResolvedValue({ success: true } as any)

    renderWithProviders(<RateChartManagement />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /D\. Automatic Rate Chart Builder/i })).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: /D\. Automatic Rate Chart Builder/i }))

    // Cow default preset (6 Fat x 5 SNF = 30 cells) should render live preview immediately
    await waitFor(() => {
      expect(screen.getByText(/30 cells generated/i)).toBeTruthy()
      expect(screen.getByText(/₹36\.00/)).toBeTruthy()
    })

    // Switch to Buffalo preset (9 Fat x 6 SNF = 54 cells, base ₹54.00/L)
    fireEvent.click(screen.getByRole('button', { name: /Load Buffalo Preset/i }))
    await waitFor(() => {
      expect(screen.getByText(/54 cells generated/i)).toBeTruthy()
      expect(screen.getByText(/₹54\.00/)).toBeTruthy()
    })

    // Auto-Create & Publish Live
    fireEvent.click(screen.getByRole('button', { name: /Auto-Create & Publish Live/i }))
    await waitFor(() => {
      expect(createDraftSpy).toHaveBeenCalledTimes(1)
      expect(submitSpy).toHaveBeenCalledWith('ver-auto')
      expect(approveSpy).toHaveBeenCalledWith('ver-auto')
      expect(activateSpy).toHaveBeenCalledWith('ver-auto', 'Ramesh Patel')
    })
    const [payload] = createDraftSpy.mock.calls[0]
    expect(payload.milkCategory).toBe('BUFFALO')
    expect(payload.pricingType).toBe('GRID')
    expect(payload.cells?.length).toBe(54)
  })

  it('P4: BillingManagement renders separated billStatus & paymentStatus with Paid/Remaining amounts', async () => {
    vi.spyOn(api.customers, 'getAll').mockResolvedValue([])
    vi.spyOn(api.billing, 'getBills').mockResolvedValue([
      {
        id: 'b-1',
        billNumber: 'BILL-2026-001',
        dairyId: mockUser.dairyId,
        customerId: 'c-1',
        customerCode: 'F-101',
        customerName: 'Ramesh Jadhav',
        periodStart: '2026-12-01',
        periodEnd: '2026-12-10',
        cycleName: 'Early Dec Cycle',
        totalMilkVolumeLiters: 100,
        totalMilkAmount: 4500,
        totalFeedDeduction: 500,
        otherAdjustments: 0,
        netPayableAmount: 4000,
        amountPaid: 1500,
        remainingPayable: 2500,
        outstandingBalance: 2500,
        billStatus: 'APPROVED',
        paymentStatus: 'PARTIALLY_PAID',
        status: 'APPROVED',
        generatedAt: '2026-12-10T10:00:00Z',
        generatedBy: 'Admin',
      },
    ])

    renderWithProviders(<BillingManagement />)

    await waitFor(() => {
      expect(screen.getByText('BILL-2026-001')).toBeTruthy()
      expect(screen.getByText('APPROVED')).toBeTruthy()
      expect(screen.getByText('PARTIALLY_PAID')).toBeTruthy()
      expect(screen.getByText(/Paid: ₹1500\.00 • Due: ₹2500\.00/)).toBeTruthy()
    })
  })

  it('P4: ReportsHub shows explicit PARTIAL P&L notice when completeness=PARTIAL and separates Farmer Settlements', async () => {
    vi.spyOn(api.collections, 'getTransactions').mockResolvedValue([])
    vi.spyOn(api.customers, 'getAll').mockResolvedValue([])
    vi.spyOn(api.billing, 'getBills').mockResolvedValue([])
    vi.spyOn(api.feed, 'getProducts').mockResolvedValue([])
    vi.spyOn(api.feed, 'getSales').mockResolvedValue([])
    vi.spyOn(api.payments, 'getAll').mockResolvedValue([])
    vi.spyOn(api.devices, 'getAll').mockResolvedValue([])
    vi.spyOn(api.collections, 'getSessions').mockResolvedValue([])
    vi.spyOn(api.ledger, 'getEntries').mockResolvedValue([])
    vi.spyOn(api.reports, 'getOperatingExpenses').mockResolvedValue({
      success: true,
      summary: { count: 0, totalOperatingExpenses: 0 },
      data: [],
    })
    vi.spyOn(api.reports, 'getProfitLoss').mockResolvedValue({
      success: true,
      data: {
        period: { fromDate: '2026-12-01', toDate: '2026-12-06', centerId: null },
        isComplete: false,
        completenessStatus: 'PARTIAL',
        incompleteReasons: ['No operating overhead expenses have been posted for the selected period.'],
        revenue: {
          milkSalesRevenue: 2000,
          milkSalesLiters: 40,
          milkSaleCount: 2,
          feedGrossSalesRevenue: 1200,
          feedReturnsAmount: 0,
          feedNetSalesRevenue: 1200,
          totalOperatingRevenue: 3200,
        },
        directCosts: {
          milkProcurementCost: 1800,
          milkProcurementLiters: 45,
          milkCollectionCount: 5,
          feedCogs: 900,
          feedCostBasisComplete: true,
          totalDirectCosts: 2700,
        },
        grossProfit: 500,
        operatingExpenses: {
          totalOperatingExpenses: 0,
          expenseCount: 0,
          byCategory: {},
        },
        netProfitLoss: 500,
        settlements: {
          farmerPayoutsSettled: 1200,
          farmerPayoutsInFlight: 300,
          farmerPayablesOutstanding: 300,
          note: 'Excluded from P&L expenses',
        },
      },
    })

    renderWithProviders(<ReportsHub />)

    await waitFor(() => {
      expect(screen.getByText(/Partial P&L Notice \(PARTIAL\)/i)).toBeTruthy()
      expect(screen.getByText(/No operating overhead expenses have been posted/i)).toBeTruthy()
      expect(screen.getByText(/Farmer Payables Settled \(Balance Sheet Cashflow/i)).toBeTruthy()
    })
  })
})
