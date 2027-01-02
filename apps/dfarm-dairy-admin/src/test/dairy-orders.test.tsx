// @vitest-environment jsdom
import React from 'react'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, waitFor, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { DairyOrdersPage } from '@/pages/store/DairyOrdersPage'

const mockApi = vi.hoisted(() => ({
  dairyOrders: {
    getPolicy: vi.fn(),
    savePolicy: vi.fn(),
    listOrders: vi.fn(),
    getOrder: vi.fn(),
    transitionStatus: vi.fn(),
    confirmCodCollected: vi.fn(),
    initiateRefund: vi.fn(),
    listNotifications: vi.fn(),
  },
}))

vi.mock('@/api', () => ({ api: mockApi }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u-1', dairyId: 'd-1', fullName: 'Dairy Admin' },
    hasPermission: () => true,
  }),
}))

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <DairyOrdersPage />
    </QueryClientProvider>
  )
}

describe('DairyOrdersPage', () => {
  afterEach(() => cleanup())

  beforeEach(() => {
    vi.clearAllMocks()
    mockApi.dairyOrders.getPolicy.mockResolvedValue({
      deliveryEnabled: true,
      serviceablePinCodes: ['411001'],
      codEnabled: true,
      onlinePaymentEnabled: false,
      subscriptionsEnabled: true,
      deliveryCharge: 20,
      taxRatePercent: 0,
    })
    mockApi.dairyOrders.listOrders.mockResolvedValue([
      {
        id: 'ord-1',
        orderNumber: 'DRY-TEST-001',
        buyerName: 'Ramesh',
        orderStatus: 'PLACED',
        paymentMethod: 'COD',
        paymentStatus: 'COD_PENDING',
        totalAmount: 180,
        deliveryAddress: { pinCode: '411001', formattedAddress: '101 Main St, Pune 411001' },
        items: [{ id: 'i-1', quantity: 2, productName: 'Cow Milk', sourceType: 'DAIRY_MILK', lineTotal: 120 }],
        timeline: [{ id: 't-1', newStatus: 'PLACED', actorType: 'CUSTOMER', actorRole: 'MILK_BUYER', reason: 'Placed' }],
      },
    ])
    mockApi.dairyOrders.transitionStatus.mockResolvedValue({
      id: 'ord-1',
      orderNumber: 'DRY-TEST-001',
      orderStatus: 'ACCEPTED',
      paymentStatus: 'COD_PENDING',
    })
  })

  it('lists Dairy orders, shows coverage policy, and accepts a placed order', async () => {
    renderPage()
    await waitFor(() => {
      expect(screen.getByText('DRY-TEST-001')).toBeTruthy()
    })
    expect(screen.getByText(/PIN codes: 411001/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /accept order/i }))
    await waitFor(() => {
      expect(mockApi.dairyOrders.transitionStatus).toHaveBeenCalledWith('ord-1', expect.objectContaining({ status: 'ACCEPTED' }))
    })
  })

  it('saves custom cart auto-clear expiry minutes in Dairy delivery policy', async () => {
    mockApi.dairyOrders.savePolicy.mockResolvedValue({
      deliveryEnabled: true,
      serviceablePinCodes: ['411001'],
      codEnabled: true,
      onlinePaymentEnabled: false,
      subscriptionsEnabled: true,
      deliveryCharge: 20,
      taxRatePercent: 0,
      cartExpiryMinutes: 45,
    })
    renderPage()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /delivery coverage policy/i })).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: /delivery coverage policy/i }))
    const input = await screen.findByLabelText(/cart auto-clear time/i)
    fireEvent.change(input, { target: { value: '45' } })
    fireEvent.click(screen.getByRole('button', { name: /save policy/i }))
    await waitFor(() => {
      expect(mockApi.dairyOrders.savePolicy).toHaveBeenCalledWith(
        expect.objectContaining({ cartExpiryMinutes: 45 })
      )
    })
  })
})
