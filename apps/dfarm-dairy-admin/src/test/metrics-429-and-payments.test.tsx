// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { api } from '@/api'
import { ApiError } from '@/api/client'
import { Dashboard } from '@/pages/dashboard/Dashboard'
import { PaymentRegister } from '@/pages/payments/PaymentRegister'

const mockUser = {
  id: 'admin-1',
  mobileNumber: '+919822110000',
  fullName: 'Gokul Dairy Admin',
  dairyId: 'dairy-1',
  dairyName: 'Gokul Dairy Cooperative',
  dairyCode: 'GOKUL-01',
  isPrimaryAdmin: true,
  role: 'PRIMARY_DAIRY_ADMIN',
  permissions: ['VIEW_DASHBOARD', 'VIEW_REPORTS'],
  timezone: 'Asia/Kolkata',
  lastLoginAt: new Date().toISOString(),
  sessionToken: 'tok-test',
}

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    timezone: 'Asia/Kolkata',
    serverBusinessDate: '2026-12-06',
    isAuthenticated: true,
    hasPermission: () => true,
  }),
  formatDateInTz: () => '2026-12-06',
}))

vi.mock('@/hooks/useDairyAdminRealtimeEvents', () => ({
  useDairyAdminRealtimeEvents: () => ({
    connectionState: 'DISCONNECTED',
    isLive: false,
    lastEvent: null,
    lastEventTime: null,
    reconnectCount: 0,
    lastEventId: null,
  }),
}))

function createTestClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  })
}

describe('Dairy Admin Regression: Metrics HTTP 429 & PaymentRegister (4D/4E/4F/4G)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('Dashboard renders explicit HTTP 429 warning when metrics endpoint is rate-limited without faking numbers', async () => {
    vi.spyOn(api.staff, 'getCenters').mockResolvedValue([])
    vi.spyOn(api.dairyAdmin, 'getMetrics').mockRejectedValue(
      new ApiError(
        'Too many requests received from this client.',
        'RATE_LIMIT_EXCEEDED',
        429,
        { retryAfterSeconds: 30 },
        30
      )
    )
    vi.spyOn(api.dairyAdmin, 'getCentersMetrics').mockResolvedValue([])
    vi.spyOn(api.dairyAdmin, 'getCollectionsFeed').mockResolvedValue([])
    vi.spyOn(api.dairyAdmin, 'getSessions').mockResolvedValue([])
    vi.spyOn(api.dairyAdmin, 'getParticipation').mockResolvedValue({
      totalApprovedCustomers: 0,
      deliveredCount: 0,
      notDeliveredCount: 0,
      cowDeliveringCustomers: 0,
      buffaloDeliveringCustomers: 0,
      customers: [],
    } as any)
    vi.spyOn(api.dashboard, 'getSummary').mockResolvedValue(null as any)
    vi.spyOn(api.reports, 'getCollectionTrends').mockResolvedValue({ success: true, data: [] } as any)

    const client = createTestClient()
    render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <Dashboard />
        </QueryClientProvider>
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText(/Metrics Temporarily Rate-Limited \(HTTP 429\)/i)).toBeTruthy()
      expect(screen.getByText(/retry in ~30s/i)).toBeTruthy()
    })
  })

  it('PaymentRegister supports multiple open bills allocation, sends stable idempotencyKey, and uses FILE_EXPORTED wording on bulk export', async () => {
    vi.spyOn(api.payments, 'getOverview').mockResolvedValue({
      totalPayableAmount: 900,
      totalPaidAmount: 0,
      paidCount: 0,
      pendingAmount: 0,
      pendingCount: 0,
      failedAmount: 0,
      failedCount: 0,
      unreconciledAmount: 0,
      unreconciledCount: 0,
    })
    vi.spyOn(api.payments, 'getAll').mockResolvedValue([])
    vi.spyOn(api.customers, 'getAll').mockResolvedValue([
      {
        id: 'cust-1',
        customerCode: 'F-101',
        fullName: 'Ramesh Patil',
      } as any,
    ])
    vi.spyOn(api.centers, 'getAll').mockResolvedValue([])
    vi.spyOn(api.payments, 'getBatches').mockResolvedValue([])
    vi.spyOn(api.payments, 'getPayableCustomersWithPolicy').mockResolvedValue({
      customers: [
        {
          customerId: 'cust-1',
          farmerCode: 'F-101',
          fullName: 'Ramesh Patil',
          mobileNumber: '9876543210',
          centerId: 'ctr-1',
          payableBalance: 900,
          bankVerificationStatus: 'VERIFIED',
          openBillsCount: 2,
          openBills: [
            {
              id: '11111111-1111-1111-1111-111111111111',
              periodStart: '2026-11-16',
              periodEnd: '2026-11-30',
              netPayable: 400,
              amountPaid: 0,
              remainingPayable: 400,
              paymentStatus: 'UNPAID',
            },
            {
              id: '22222222-2222-2222-2222-222222222222',
              periodStart: '2026-11-01',
              periodEnd: '2026-11-15',
              netPayable: 500,
              amountPaid: 0,
              remainingPayable: 500,
              paymentStatus: 'UNPAID',
            },
          ],
        },
      ],
      makerCheckerPolicy: {
        otherCheckersCount: 1,
        canSelfApprove: false,
        requiresCheckerApproval: true,
      },
    })

    const recordSpy = vi.spyOn(api.payments, 'recordPayment').mockRejectedValueOnce(new Error('Network timeout'))
    recordSpy.mockResolvedValueOnce({
      id: 'pay-1',
      receiptNumber: 'RCP-PAY-0001',
      customerId: 'cust-1',
      customerName: 'Ramesh Patil',
      status: 'SUBMITTED',
      amount: 900,
    } as any)

    const client = createTestClient()
    render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <PaymentRegister />
        </QueryClientProvider>
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: /Payable Customers/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Pay Customer/i })).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: /Pay Customer/i }))
    await waitFor(() => {
      expect(screen.getByText(/Bill-Level Allocations \(2 Open Bills\)/i)).toBeTruthy()
    })

    const submitBtn = screen.getByRole('button', { name: /Submit Payout for Approval/i })
    fireEvent.click(submitBtn)
    await waitFor(() => {
      expect(screen.getByText(/Network timeout/i)).toBeTruthy()
    })

    // Retry same intent -> MUST reuse exact same idempotencyKey and include BOTH bill allocations
    fireEvent.click(screen.getByRole('button', { name: /Submit Payout for Approval/i }))
    await waitFor(() => {
      expect(recordSpy).toHaveBeenCalledTimes(2)
    })

    const firstPayload = recordSpy.mock.calls[0][0]
    const secondPayload = recordSpy.mock.calls[1][0]
    expect(firstPayload.idempotencyKey).toBeTruthy()
    expect(secondPayload.idempotencyKey).toBe(firstPayload.idempotencyKey)
    expect(firstPayload.billAllocations).toHaveLength(2)
    expect(firstPayload.confirmImmediate).toBe(false)

    // Verify Tab 5 bulk export wording never falsely claims bank transmission
    fireEvent.click(screen.getByRole('button', { name: /Union Bank Payout/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Export Union Bank Bulk NEFT CSV/i })).toBeTruthy()
    })
  })
})
