// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const mockState = {
  isNetworkOnline: false,
}

const stableOperator = { userId: 'op-1', fullName: 'Operator', centerId: 'ctr-1' }
const stableCustomersList = [
  {
    id: 'cust-1',
    dairyId: 'dairy-1111',
    centerId: 'ctr-1',
    centerName: 'Main Center',
    farmerCode: 'F-101',
    customerCode: 'F-101',
    fullName: 'Ramesh Farmer',
    mobileNumber: '9876543210',
    village: 'Anand',
    permittedCategories: ['COW' as const],
    preferredCategory: 'COW' as const,
    balanceDue: 0,
    status: 'ACTIVE' as const,
  },
]
const stableDirectoryMeta = { lastSyncedAt: '2026-12-05T04:00:00Z', count: 1 }
const stableSession = {
  id: 'ses-1',
  centerId: 'ctr-1',
  businessDate: '2026-12-05',
  date: '2026-12-05',
  shift: 'MORNING',
  status: 'OPEN',
}
const stableRefreshFn = vi.fn(async () => {})
const stableRegisterFn = vi.fn()

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    dairyId: 'dairy-1111',
    operator: stableOperator,
  }),
}))

vi.mock('@/context/HardwareContext', () => ({
  useHardware: () => ({
    customersList: stableCustomersList,
    directorySyncMeta: stableDirectoryMeta,
    isNetworkOnline: mockState.isNetworkOnline,
    activeSession: stableSession,
    refreshCustomersAndTemplates: stableRefreshFn,
    registerProvisionalCustomerOffline: stableRegisterFn,
  }),
}))

vi.mock('@/services/local-storage', () => ({
  localDB: {
    getCustomers: vi.fn(async () => []),
    searchCustomers: vi.fn(async () => []),
    getProvisionalCustomers: vi.fn(async () => []),
  },
}))

vi.mock('@/api/client', () => ({
  collectionsApi: {
    getParticipation: vi.fn(async () => ({
      source: 'CACHE_OFFLINE' as const,
      cachedAt: '2026-12-05T05:00:00.000Z',
      isStale: true,
      summary: {
        organizationId: 'dairy-1111',
        centerId: 'ctr-1',
        businessDate: '2026-12-05',
        shift: 'ALL',
        totalApprovedCustomers: 10,
        deliveredCount: 7,
        notDeliveredCount: 3,
        collectionCount: 9,
        cowDeliveringCustomers: 5,
        buffaloDeliveringCustomers: 2,
        cowLiters: 42.5,
        buffaloLiters: 21.0,
        totalLiters: 63.5,
        totalAmount: 3100,
        generatedAt: '2026-12-05T05:00:00.000Z',
        customers: [
          {
            customerId: 'cust-1',
            farmerCode: 'F-101',
            fullName: 'Ramesh Farmer',
            maskedMobile: '******3210',
            village: 'Anand',
            centerId: 'ctr-1',
            centerName: 'Main Center',
            permittedCategories: ['COW'],
            delivered: true,
            collectionCount: 2,
            cowLiters: 10,
            buffaloLiters: 0,
            totalLiters: 10,
            totalAmount: 450,
            shiftsDelivered: ['MORNING'],
            lastCollectionAt: '2026-12-05T02:00:00Z',
          },
        ],
      },
    })),
  },
}))

vi.mock('@/components/workspace/RegisterProvisionalCustomerModal', () => ({
  RegisterProvisionalCustomerModal: () => null,
}))

vi.mock('@/pages/customers/CustomerDetailModal', () => ({
  CustomerDetailModal: () => null,
}))

import { CustomerLookup } from '@/pages/customers/CustomerLookup'

describe('Collection App 11.6: CustomerLookup Offline Participation Cache & Stale Notice', () => {
  beforeEach(() => {
    mockState.isNetworkOnline = false
  })

  afterEach(() => {
    cleanup()
  })

  it('displays Total Approved, Delivered Today, Not Delivered metrics and explicit Cached Offline notice when offline', async () => {
    render(
      <MemoryRouter>
        <CustomerLookup />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('10')).toBeTruthy()
      expect(screen.getByText(/7 \(9 txns\)/)).toBeTruthy()
      expect(screen.getByText('3')).toBeTruthy()
    })

    // Expect explicit offline/cached indicator so stale participation counts are never misrepresented as live
    expect(screen.getByText(/Cached Offline/i)).toBeTruthy()
  })
})
