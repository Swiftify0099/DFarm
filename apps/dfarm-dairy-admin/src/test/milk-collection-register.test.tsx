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
  dairyId: 'dairy-1',
  dairyName: 'Shree Ganesh Dairy',
  dairyCode: 'SGD-01',
  isPrimaryAdmin: true,
  role: 'PRIMARY_DAIRY_ADMIN' as const,
  permissions: ['collections:view_all'],
  lastLoginAt: new Date().toISOString(),
  sessionToken: 'tok-1',
}

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isAuthenticated: true,
    timezone: 'Asia/Kolkata',
    serverBusinessDate: '2026-12-30',
    hasPermission: () => true,
    refreshSession: vi.fn(),
    setLiveAmcEntitlement: vi.fn(),
    amcEntitlement: null,
  }),
}))

import { api } from '@/api'
import { MilkCollectionRegister } from '@/pages/collection/MilkCollectionRegister'

function renderRegister() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MilkCollectionRegister />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

describe('MilkCollectionRegister null safety', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('renders rows with null SNF and nullable numeric fields without throwing toFixed errors', async () => {
    vi.spyOn(api.collections, 'getTransactions').mockResolvedValue([
      {
        id: 'txn-1',
        transactionId: 'TXN-001',
        dairyId: 'dairy-1',
        sessionId: 'ses-1',
        customerId: 'cust-1',
        customerCode: 'FRM-101',
        customerName: 'Suresh Kumar',
        timestamp: '2026-12-30T06:30:00.000Z',
        date: '2026-12-30',
        shift: 'MORNING',
        milkCategory: 'COW',
        weightLiters: 12.5,
        fatPercentage: 4.5,
        snfPercentage: null,
        clrDensity: null,
        temperatureCelsius: null,
        appliedRatePerLiter: 38.25,
        rateChartVersion: 2,
        rateChartId: 'rc-1',
        totalAmount: 478.13,
        deviceId: 'dev-1',
        operatorId: 'op-1',
        status: 'CONFIRMED',
        syncState: 'SYNCED',
      },
      {
        id: 'txn-2',
        transactionId: 'TXN-002',
        dairyId: 'dairy-1',
        sessionId: 'ses-1',
        customerId: 'cust-2',
        customerCode: null as unknown as string,
        customerName: null as unknown as string,
        timestamp: '2026-12-30T07:00:00.000Z',
        date: '2026-12-30',
        shift: 'MORNING',
        milkCategory: 'BUFFALO',
        weightLiters: null as unknown as number,
        fatPercentage: null as unknown as number,
        snfPercentage: undefined as unknown as number | null,
        clrDensity: null,
        appliedRatePerLiter: null as unknown as number,
        rateChartVersion: 1,
        rateChartId: 'rc-2',
        totalAmount: null as unknown as number,
        deviceId: 'dev-1',
        operatorId: 'op-1',
        status: 'CONFIRMED',
        syncState: 'SYNCED',
      },
    ])

    renderRegister()

    await waitFor(() => {
      expect(screen.getByText('TXN-001')).toBeTruthy()
    })

    expect(screen.getByText('Suresh Kumar')).toBeTruthy()
    expect(screen.getByText('12.50 L')).toBeTruthy()
    expect(screen.getByText('4.5%')).toBeTruthy()
    expect(screen.getByText('₹478.13')).toBeTruthy()
    expect(screen.getByText('TXN-002')).toBeTruthy()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(5)

    // Opening the Receipt modal on the null-SNF row must not throw
    fireEvent.click(screen.getAllByRole('button', { name: 'Receipt' })[0])
    await waitFor(() => {
      expect(screen.getByText('Intake Receipt: TXN-001')).toBeTruthy()
    })
    expect(screen.getByText('4.5% / —')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    // Opening the Adjust modal on the null-weight row must not throw
    fireEvent.click(screen.getAllByRole('button', { name: 'Adjust' })[1])
    await waitFor(() => {
      expect(screen.getByText('Adjust Transaction TXN-002')).toBeTruthy()
    })
  })

  it('filters safely when customerCode or customerName is null', async () => {
    vi.spyOn(api.collections, 'getTransactions').mockResolvedValue([
      {
        id: 'txn-3',
        transactionId: 'TXN-003',
        dairyId: 'dairy-1',
        sessionId: 'ses-1',
        customerId: 'cust-3',
        customerCode: null as unknown as string,
        customerName: null as unknown as string,
        timestamp: '2026-12-30T07:15:00.000Z',
        date: '2026-12-30',
        shift: 'MORNING',
        milkCategory: 'COW',
        weightLiters: 5,
        fatPercentage: 4.0,
        snfPercentage: null,
        appliedRatePerLiter: 35,
        rateChartVersion: 1,
        rateChartId: 'rc-1',
        totalAmount: 175,
        deviceId: 'dev-1',
        operatorId: 'op-1',
        status: 'CONFIRMED',
        syncState: 'SYNCED',
      },
    ])

    renderRegister()

    await waitFor(() => {
      expect(screen.getByText('TXN-003')).toBeTruthy()
    })

    fireEvent.change(screen.getByPlaceholderText(/Search by farmer name/i), {
      target: { value: 'TXN-003' },
    })

    expect(screen.getByText('TXN-003')).toBeTruthy()
  })

  it('renders Dairy Sales rows with null numeric fields safely', async () => {
    vi.spyOn(api.collections, 'getTransactions').mockResolvedValue([])
    vi.spyOn(api.sales, 'getSales').mockResolvedValue([
      {
        id: 'sale-1',
        saleCode: 'SAL-001',
        organizationId: 'dairy-1',
        centerId: 'ctr-1',
        rfidCardId: 'card-1',
        cardUid: 'ABCD1234',
        holderName: 'Buyer One',
        milkCategory: 'COW',
        quantityLiters: null as unknown as number,
        fatPercentage: null,
        snfPercentage: null,
        appliedRatePerLiter: null as unknown as number,
        totalAmount: null as unknown as number,
        businessDate: '2026-12-30',
        shift: 'MORNING',
        weightSource: 'MANUAL',
        fatSource: 'MANUAL',
        snfSource: 'MANUAL',
        clrSource: 'MANUAL',
        deviceId: 'dev-1',
        operatorName: 'Op',
        deviceCapturedAt: '2026-12-30T07:00:00.000Z',
        serverReceivedAt: '2026-12-30T07:00:00.000Z',
        syncedAt: '2026-12-30T07:00:00.000Z',
        idempotencyKey: 'idem-1',
        transactionStatus: 'COMPLETED',
      } as any,
    ])

    renderRegister()
    fireEvent.click(screen.getByRole('button', { name: /Dairy Sales \/ RFID Debit/i }))

    await waitFor(() => {
      expect(screen.getByText('SAL-001')).toBeTruthy()
    })
    expect(screen.getByText('—')).toBeTruthy()
    expect(screen.getByText(/@ —/)).toBeTruthy()
    expect(screen.getByText(/• —/)).toBeTruthy()
  })
})
