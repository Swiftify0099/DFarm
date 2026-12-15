// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

const sendOtpMock = vi.fn()

const authState = {
  user: {
    id: 'admin-1',
    mobileNumber: '+919999999999',
    fullName: 'Suresh Kulkarni',
    dairyId: 'dairy-uuid-1111',
    dairyName: 'Sahyadri Cooperative Dairy',
    dairyCode: 'SAHY-01',
    isPrimaryAdmin: true,
    role: 'DAIRY_OWNER' as string,
    permissions: [
      'advances:read',
      'advances:approve',
      'advances:disburse',
      'advances:recover',
      'bonus:read',
      'bonus:manage',
      'bonus:approve',
      'helpdesk:manage',
      'billing:manage',
      'billing:read',
      'feed:manage',
    ],
    lastLoginAt: new Date().toISOString(),
    sessionToken: 'tok-1',
  },
  isAuthenticated: true,
  isFarmer: false,
  timezone: 'Asia/Kolkata',
  serverBusinessDate: '2026-12-10',
  hasPermission: (perm: string) => {
    if (authState.isFarmer) return false
    return authState.user.permissions.includes(perm) || authState.user.role === 'DAIRY_OWNER'
  },
  sendOtp: sendOtpMock,
  loginWithOtp: vi.fn(),
}

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => authState,
  formatDateInTz: (v: string) => v || '2026-12-10',
}))

import { I18nProvider } from '@/i18n/I18nContext'
import { Login } from '@/pages/auth/Login'
import { Sidebar } from '@/components/layout/Sidebar'
import { AdvancesManagement } from '@/pages/advances/AdvancesManagement'
import { MilkSalesAndDispatch } from '@/pages/sales/MilkSalesAndDispatch'
import { AnnualBonusManagement } from '@/pages/bonus/AnnualBonusManagement'
import { SupportHelpdesk } from '@/pages/support/SupportHelpdesk'
import { LiveCollectionCounter } from '@/pages/collection/LiveCollectionCounter'
import { BillingManagement } from '@/pages/billing/BillingManagement'
import { PaymentRegister } from '@/pages/payments/PaymentRegister'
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

describe('Unified Dairy Operations UI, Bilingual EN/MR, Role Isolation & PDF Actions', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    sendOtpMock.mockReset()
    authState.isFarmer = false
    authState.user.role = 'DAIRY_OWNER'
    authState.user.permissions = [
      'advances:read',
      'advances:approve',
      'advances:disburse',
      'advances:recover',
      'bonus:read',
      'bonus:manage',
      'bonus:approve',
      'helpdesk:manage',
      'billing:manage',
      'billing:read',
      'feed:manage',
    ]
  })

  afterEach(() => {
    cleanup()
  })

  it('Login supports Staff vs Farmer selector & Marathi bilingual switch', async () => {
    sendOtpMock.mockResolvedValue({ success: true, message: 'OTP sent', previewOtp: '654321' })
    renderWithProviders(<Login />)

    expect(screen.getByText('Dairy Staff / Admin')).toBeTruthy()
    expect(screen.getByText('Farmer / Milk Producer')).toBeTruthy()

    // Switch language to Marathi
    fireEvent.click(screen.getByText('मराठी'))
    expect(await screen.findByText('डेअरी कर्मचारी / मालक')).toBeTruthy()
    expect(screen.getByText('शेतकरी / दूध उत्पादक')).toBeTruthy()

    // Switch back to EN & select Farmer portal login
    fireEvent.click(screen.getByText('EN'))
    fireEvent.click(screen.getByText('Farmer / Milk Producer'))
    expect(screen.getByText('Farmer Producer Sign In')).toBeTruthy()

    const mobileInput = screen.getByPlaceholderText('Enter 10-digit mobile number')
    fireEvent.change(mobileInput, { target: { value: '9876543210' } })
    fireEvent.click(screen.getByRole('button', { name: /Send Authentication OTP/i }))

    await waitFor(() => {
      expect(sendOtpMock).toHaveBeenCalledWith('9876543210', 'FARMER')
    })
  })

  it('Sidebar strictly isolates Farmer Portal & Storekeeper roles', () => {
    const pendingSpy = vi.spyOn(api.customers, 'getPending').mockResolvedValue([])

    // 1. Farmer role cannot see Staff modules and never queries /pendingRegistrations
    authState.isFarmer = true
    authState.user.role = 'FARMER_CUSTOMER'
    authState.user.permissions = []

    const { unmount } = renderWithProviders(<Sidebar isOpen={true} onClose={() => {}} />)
    expect(screen.getByText('Farmer Home')).toBeTruthy()
    expect(screen.getByText('My Khata & Advances')).toBeTruthy()
    expect(screen.getByText('My Annual Bonus')).toBeTruthy()
    expect(screen.getByText('Support & Helpdesk')).toBeTruthy()
    expect(screen.queryByText('Milk Bills & Statements')).toBeNull()
    expect(screen.queryByText('Staff & Permissions')).toBeNull()
    expect(screen.queryByText('Pending Approvals')).toBeNull()
    expect(pendingSpy).not.toHaveBeenCalled()
    unmount()

    // 2. Storekeeper (INVENTORY_MANAGER) only sees Feed & permitted items, not Billing/Staff
    authState.isFarmer = false
    authState.user.role = 'INVENTORY_MANAGER'
    authState.user.permissions = ['feed:manage', 'feed:sale', 'feed:read']

    renderWithProviders(<Sidebar isOpen={true} onClose={() => {}} />)
    expect(screen.getAllByText('Feed & Stock Inventory').length).toBeGreaterThan(0)
    expect(screen.queryByText('Milk Bills & Statements')).toBeNull()
    expect(screen.queryByText('Staff & Permissions')).toBeNull()
  })

  it('renders Advances, Milk Sales & Bulk Dispatch, Annual Bonus & Support Helpdesk modules', async () => {
    vi.spyOn(api.advances, 'list').mockResolvedValue([
      {
        id: 'adv-1',
        advanceNumber: 'ADV-1001',
        customerName: 'Ramesh Jadhav',
        farmerCode: 'F-101',
        advanceDate: '2026-12-10',
        requestedAmount: 2000,
        approvedAmount: 2000,
        principalAmount: 2000,
        totalRecoveredAmount: 500,
        outstandingAmount: 1500,
        status: 'PARTIALLY_RECOVERED',
        reason: 'Cattle feed support',
      },
    ])
    vi.spyOn(api.advances, 'getReport').mockResolvedValue({
      summary: { activeCount: 1, pendingCount: 0, totalDisbursed: 2000, totalOutstanding: 1500 },
    })
    vi.spyOn(api.customers, 'getAll').mockResolvedValue([])

    const advView = renderWithProviders(<AdvancesManagement />)
    expect(await screen.findByText('ADV-1001')).toBeTruthy()
    expect(screen.getByText('₹1500.00')).toBeTruthy()
    advView.unmount()

    vi.spyOn(api.milkSales, 'listRetail').mockResolvedValue([
      {
        id: 'rs-1',
        saleCode: 'RS-9001',
        businessDate: '2026-12-10',
        buyerName: 'Walk-in Patron',
        milkCategory: 'COW',
        quantityLiters: 5,
        ratePerLiter: 60,
        grossAmount: 300,
        netAmount: 300,
        paymentMode: 'CASH',
        status: 'COMPLETED',
      },
    ])
    vi.spyOn(api.milkSales, 'getSalesRates').mockResolvedValue([])
    vi.spyOn(api.milkSales, 'listBulkBuyers').mockResolvedValue([])
    vi.spyOn(api.milkSales, 'listBulkDispatches').mockResolvedValue([])
    const salesView = renderWithProviders(<MilkSalesAndDispatch />)
    expect(await screen.findByText('RS-9001')).toBeTruthy()
    salesView.unmount()

    vi.spyOn(api.bonus, 'listSchemes').mockResolvedValue([
      {
        id: 'sch-1',
        schemeCode: 'BON-2026-01',
        name: 'Diwali Milk Producer Bonus',
        financialYear: '2026-27',
        calculationModel: 'HYBRID',
        status: 'APPROVED',
        eligibleFarmersCount: 12,
        totalEstimatedPayout: 15000,
        totalPostedAmount: 0,
      },
    ])
    const bonusView = renderWithProviders(<AnnualBonusManagement />)
    expect(await screen.findByText(/Diwali Milk Producer Bonus/)).toBeTruthy()
    bonusView.unmount()

    vi.spyOn(api.support, 'listTickets').mockResolvedValue([
      {
        id: 'tkt-1',
        ticketNumber: 'TKT-8801',
        subject: 'Check SNF chart rounding',
        category: 'BILLING_PAYMENTS',
        priority: 'HIGH',
        status: 'OPEN',
        description: 'Review evening slab',
      },
    ])
    vi.spyOn(api.support, 'listKb').mockResolvedValue([])
    vi.spyOn(api.support, 'getAnalytics').mockResolvedValue({ openCount: 1, resolvedCount: 0, totalCount: 1 })
    vi.spyOn(api.support, 'getSla').mockResolvedValue([])
    const supportView = renderWithProviders(<SupportHelpdesk />)
    expect(await screen.findByText(/TKT-8801/)).toBeTruthy()
    supportView.unmount()
  })

  it('LiveCollectionCounter separates software offset from blocked analyzer EEPROM calibration', async () => {
    vi.spyOn(api.customers, 'getAll').mockResolvedValue([])
    renderWithProviders(<LiveCollectionCounter />)

    fireEvent.click(screen.getByRole('button', { name: /Calibration Policy/i }))
    expect(await screen.findByText(/App Software Offset Adjustment/i)).toBeTruthy()
    expect(screen.getByText(/Hardware Machine Calibration \(EKOMILK_ULTRA\)/i)).toBeTruthy()
    expect(screen.getByText('BLOCKED_UNVERIFIED_PROTOCOL')).toBeTruthy()
    expect(screen.getByText(/undocumented RS232 write\/EEPROM calibration commands/i)).toBeTruthy()
  })

  it('BillingManagement and PaymentRegister trigger real PDF downloads and never call window.alert', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {})

    vi.spyOn(api.customers, 'getAll').mockResolvedValue([])
    vi.spyOn(api.centers, 'getAll').mockResolvedValue([])
    vi.spyOn(api.billing, 'getBills').mockResolvedValue([
      {
        id: 'bill-uuid-1',
        dairyId: 'dairy-uuid-1111',
        billNumber: 'BILL-2026-001',
        customerId: 'cust-1',
        customerName: 'Ramesh Jadhav',
        customerCode: 'F-101',
        cycleName: 'Dec Cycle 1',
        periodStart: '2026-12-01',
        periodEnd: '2026-12-10',
        totalMilkVolumeLiters: 100,
        totalMilkAmount: 4500,
        totalFeedDeduction: 500,
        otherAdjustments: 0,
        netPayableAmount: 4000,
        amountPaid: 0,
        remainingPayable: 4000,
        outstandingBalance: 4000,
        billStatus: 'FINALIZED',
        status: 'FINALIZED',
        paymentStatus: 'UNPAID',
        generatedBy: 'Suresh Kulkarni',
        generatedAt: '2026-12-10T10:00:00Z',
      },
    ])
    vi.spyOn(api.billing, 'getBillById').mockResolvedValue({
      id: 'bill-uuid-1',
      items: [],
    } as any)
    const billPdfSpy = vi.spyOn(api.billing, 'downloadPdf').mockResolvedValue(undefined)

    const billView = renderWithProviders(<BillingManagement />)
    const stmtBtn = await screen.findByRole('button', { name: /Statement/i })
    fireEvent.click(stmtBtn)
    const printBillBtn = await screen.findByRole('button', { name: /Print \/ PDF/i })
    fireEvent.click(printBillBtn)

    await waitFor(() => {
      expect(billPdfSpy).toHaveBeenCalledWith('bill-uuid-1', 'BILL-2026-001')
    })
    billView.unmount()

    vi.spyOn(api.payments, 'getOverview').mockResolvedValue({
      totalPaidOut: 4000,
      pendingSettlementAmount: 0,
      activeBatchesCount: 0,
      failedPayoutsCount: 0,
    } as any)
    vi.spyOn(api.payments, 'getAll').mockResolvedValue([
      {
        id: 'pay-uuid-1',
        receiptNumber: 'RCP-2026-001',
        customerId: 'cust-1',
        customerName: 'Ramesh Jadhav',
        customerCode: 'F-101',
        amount: 4000,
        paymentMethod: 'BANK_TRANSFER',
        transactionReference: 'UTR123456',
        paymentDate: '2026-12-10',
        status: 'SETTLED',
      } as any,
    ])
    vi.spyOn(api.payments, 'getPayableCustomersWithPolicy').mockResolvedValue({
      customers: [],
      makerCheckerPolicy: { otherCheckersCount: 1, canSelfApprove: false, requiresCheckerApproval: true },
    })
    vi.spyOn(api.payments, 'getBatches').mockResolvedValue([])
    const voucherPdfSpy = vi.spyOn(api.payments, 'downloadVoucherPdf').mockResolvedValue(undefined)

    renderWithProviders(<PaymentRegister />)
    const receiptBtn = await screen.findByRole('button', { name: /^Receipt$/i })
    fireEvent.click(receiptBtn)
    const printVoucherBtn = await screen.findByRole('button', { name: /Print Voucher \/ PDF/i })
    fireEvent.click(printVoucherBtn)

    await waitFor(() => {
      expect(voucherPdfSpy).toHaveBeenCalledWith('pay-uuid-1', 'RCP-2026-001')
    })
    expect(alertSpy).not.toHaveBeenCalled()
  })
})
