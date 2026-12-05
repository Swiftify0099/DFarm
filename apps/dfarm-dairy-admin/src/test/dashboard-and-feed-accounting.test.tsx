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
  permissions: ['feed:manage', 'feed:sale', 'reports:dairy_read', 'collections:view_all'],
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

vi.mock('@/hooks/useDairyAdminRealtimeEvents', () => ({
  useDairyAdminRealtimeEvents: () => ({
    connectionState: 'DISCONNECTED',
    isLive: false,
  }),
}))

import { FeedInventory } from '@/pages/feed/FeedInventory'
import { Dashboard } from '@/pages/dashboard/Dashboard'
import { api } from '@/api'

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  )
}

describe('Dairy Admin 11.7 & 11.8: Dashboard Filters, Participation & Feed Financial Accounting UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('FeedInventory eliminates Auto 85% guesswork, flags Unknown Cost, and exposes financial tabs', async () => {
    vi.spyOn(api.feed, 'getCategories').mockResolvedValue([])
    vi.spyOn(api.feed, 'getProducts').mockResolvedValue([
      {
        id: 'p-1',
        dairyId: mockUser.dairyId,
        sku: 'UNK-01',
        name: 'Unpriced Supplement',
        category: 'General',
        unit: 'BAG',
        purchaseRate: 0,
        weightedAvgCost: 0,
        costBasisKnown: false,
        sellingRate: 800,
        availableStock: 10,
        minStockAlertLevel: 2,
        status: 'ACTIVE',
        description: '',
        updatedAt: '2026-12-05T05:00:00Z',
      } as any,
    ])
    vi.spyOn(api.feed, 'getMovements').mockResolvedValue([])
    vi.spyOn(api.feed, 'getSales').mockResolvedValue([])
    vi.spyOn(api.feed, 'getSuppliers').mockResolvedValue([])
    vi.spyOn(api.feed, 'getPurchases').mockResolvedValue([])
    vi.spyOn(api.feed, 'getReturns').mockResolvedValue([])
    vi.spyOn(api.feed, 'getRepayments').mockResolvedValue([])
    vi.spyOn(api.feed, 'getCustomerOutstanding').mockResolvedValue([])
    vi.spyOn(api.feed, 'getCashLedger').mockResolvedValue({
      balances: { cashInHand: 1500, onlineBank: 500, netBalance: 2000, totalInflow: 2000, totalOutflow: 0 },
      entries: [],
    })
    vi.spyOn(api.feed, 'getFinancialSummary').mockResolvedValue({
      totalProducts: 1,
      totalStockUnits: 10,
      lowStockProductsCount: 0,
      unknownCostProductsCount: 1,
      totalInventoryValueAtCost: 0,
      totalInventoryRetailValue: 8000,
      expectedProfitOnCurrentStock: 0,
      purchaseCount: 0,
      totalPurchasesAmount: 0,
      totalPurchaseTax: 0,
      totalPurchaseDiscount: 0,
      totalSupplierPaid: 0,
      supplierPayableOutstanding: 0,
      salesCount: 0,
      grossSalesRevenue: 0,
      totalReturnsAmount: 0,
      netSalesRevenue: 0,
      cashSalesRevenue: 0,
      onlineSalesRevenue: 0,
      ledgerDebitSalesRevenue: 0,
      totalCogs: 0,
      grossProfit: 0,
      grossMarginPercent: 0,
      costBasisComplete: false,
      feedCashInHandBalance: 1500,
      feedOnlineBankBalance: 500,
      feedTreasuryTotalInflow: 2000,
      feedTreasuryTotalOutflow: 0,
      feedTreasuryNetBalance: 2000,
      customerFeedReceivablesGross: 0,
      customerFeedCreditsDirect: 0,
      customerFeedOutstandingNet: 0,
    })
    vi.spyOn(api.feed, 'getLocalSyncMeta').mockResolvedValue(null)
    vi.spyOn(api.staff, 'getCenters').mockResolvedValue([])
    vi.spyOn(api.customers, 'getAll').mockResolvedValue([])

    renderWithProviders(<FeedInventory />)

    await waitFor(() => {
      expect(screen.getByText('Unpriced Supplement')).toBeTruthy()
    })

    // Zero "Auto 85%" guesswork string anywhere in DOM
    expect(screen.queryByText(/Auto 85%/i)).toBeNull()
    expect(screen.getAllByText(/Cost Unknown/i).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /Purchases/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Suppliers/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Feed Cash & Bank/i })).toBeTruthy()
  })

  it('Dashboard passes server-enforced shift/milkCategory/status filters to metrics and renders participation breakdown', async () => {
    const getMetricsSpy = vi.spyOn(api.dairyAdmin, 'getMetrics').mockResolvedValue({
      businessDate: '2026-12-05',
      organizationId: mockUser.dairyId,
      centerId: null,
      totalMilkLiters: 120.5,
      totalAmount: 5800,
      transactionCount: 15,
      cowLiters: 80.5,
      buffaloLiters: 40,
      activeSessionsCount: 1,
      totalStationsCount: 2,
      onlineStationsCount: 2,
      degradedStationsCount: 0,
      offlineStationsCount: 0,
      blockedStationsCount: 0,
      pendingSyncCount: 0,
      manualReviewCount: 0,
      rejectedCount: 0,
      totalCustomers: 20,
      activeCustomers: 18,
      pendingApprovals: 2,
      totalApprovedCustomers: 18,
      deliveredCount: 11,
      notDeliveredCount: 7,
      cowDeliveringCustomers: 8,
      buffaloDeliveringCustomers: 3,
      lastCollectionTime: '2026-12-05T04:30:00Z',
      lastUpdated: '2026-12-05T05:00:00Z',
    })
    vi.spyOn(api.dairyAdmin, 'getCentersMetrics').mockResolvedValue([])
    vi.spyOn(api.dairyAdmin, 'getCollectionsFeed').mockResolvedValue([])
    vi.spyOn(api.dairyAdmin, 'getSessions').mockResolvedValue([])
    vi.spyOn(api.dairyAdmin, 'getParticipation').mockResolvedValue({
      organizationId: mockUser.dairyId,
      centerId: null,
      businessDate: '2026-12-05',
      shift: 'ALL',
      totalApprovedCustomers: 18,
      deliveredCount: 11,
      notDeliveredCount: 7,
      collectionCount: 15,
      cowDeliveringCustomers: 8,
      buffaloDeliveringCustomers: 3,
      cowLiters: 80.5,
      buffaloLiters: 40,
      totalLiters: 120.5,
      totalAmount: 5800,
      generatedAt: '2026-12-05T05:00:00Z',
      customers: [],
    })
    vi.spyOn(api.staff, 'getCenters').mockResolvedValue([])

    renderWithProviders(<Dashboard />)

    await waitFor(() => {
      expect(getMetricsSpy).toHaveBeenCalled()
      expect(screen.getByText(/Customer Delivery Participation & Active Farmer Stats/i)).toBeTruthy()
      expect(screen.getAllByText('11').length).toBeGreaterThan(0)
      expect(screen.getAllByText('7').length).toBeGreaterThan(0)
    })

    // Expect filter defaults sent cleanly to backend
    expect(getMetricsSpy.mock.calls[0][0]).toMatchObject({
      centerId: 'ALL',
      shift: 'ALL',
      milkCategory: 'ALL',
      transactionStatus: 'COMPLETED',
    })

    // Change shift filter to EVENING and verify backend refetch receives shift: 'EVENING'
    const shiftSelect = screen.getByLabelText('Shift Filter')
    fireEvent.change(shiftSelect, { target: { value: 'EVENING' } })
    await waitFor(() => {
      expect(getMetricsSpy.mock.calls.some((c) => c[0]?.shift === 'EVENING')).toBe(true)
    })
  })
})
