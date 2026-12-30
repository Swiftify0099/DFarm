// @vitest-environment jsdom
import React from 'react'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, waitFor, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { CentralOrdersPage } from '@/features/central-store/CentralOrdersPage'

const mockState = vi.hoisted(() => ({
  permissions: ['central_orders:read', 'central_orders:manage'] as string[],
  centralOrdersApi: {
    getPolicy: vi.fn(),
    savePolicy: vi.fn(),
    listOrders: vi.fn(),
    getOrder: vi.fn(),
    transitionStatus: vi.fn(),
    confirmCodCollected: vi.fn(),
    initiateRefund: vi.fn(),
    listNotifications: vi.fn(),
    runSubscriptions: vi.fn(),
    releaseExpired: vi.fn(),
  },
}))

vi.mock('@/api/client', () => ({ centralOrdersApi: mockState.centralOrdersApi }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'sa-1', fullName: 'Super Admin', permissions: mockState.permissions },
  }),
}))

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <CentralOrdersPage />
    </QueryClientProvider>
  )
}

describe('CentralOrdersPage', () => {
  afterEach(() => cleanup())

  beforeEach(() => {
    vi.clearAllMocks()
    mockState.permissions = ['central_orders:read', 'central_orders:manage']
    mockState.centralOrdersApi.getPolicy.mockResolvedValue({
      deliveryEnabled: true,
      serviceablePinCodes: ['411001'],
      codEnabled: true,
      onlinePaymentEnabled: false,
      deliveryCharge: 40,
      taxRatePercent: 0,
    })
    mockState.centralOrdersApi.listOrders.mockResolvedValue([
      {
        id: 'c-1',
        orderNumber: 'DFC-TEST-001',
        buyerName: 'Sita',
        orderStatus: 'PLACED',
        paymentMethod: 'COD',
        paymentStatus: 'COD_PENDING',
        totalAmount: 640,
        deliveryAddress: { pinCode: '411001', formattedAddress: 'Pune 411001' },
        items: [{ id: 'ci-1', quantity: 1, productName: 'DFarm Ghee', lineTotal: 600 }],
        timeline: [{ id: 'ct-1', newStatus: 'PLACED', actorType: 'CUSTOMER', actorRole: 'MILK_BUYER' }],
      },
    ])
    mockState.centralOrdersApi.transitionStatus.mockResolvedValue({
      id: 'c-1',
      orderNumber: 'DFC-TEST-001',
      orderStatus: 'ACCEPTED',
    })
    mockState.centralOrdersApi.runSubscriptions.mockResolvedValue({ ordersCreated: 1, skipped: 0, failed: 0 })
  })

  it('allows Super Admin to accept central orders and trigger idempotent subscription runner', async () => {
    renderPage()
    await waitFor(() => {
      expect(screen.getByText('DFC-TEST-001')).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: /^accept$/i }))
    await waitFor(() => {
      expect(mockState.centralOrdersApi.transitionStatus).toHaveBeenCalledWith('c-1', { status: 'ACCEPTED', reason: undefined })
    })
    fireEvent.click(screen.getByRole('button', { name: /run subscriptions/i }))
    await waitFor(() => {
      expect(mockState.centralOrdersApi.runSubscriptions).toHaveBeenCalled()
    })
  })

  it('hides mutation actions for read-only Platform Operators', async () => {
    mockState.permissions = ['central_orders:read']
    renderPage()
    await waitFor(() => {
      expect(screen.getByText('DFC-TEST-001')).toBeTruthy()
    })
    expect(screen.queryByRole('button', { name: /coverage policy/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^accept$/i })).toBeNull()
  })
})
