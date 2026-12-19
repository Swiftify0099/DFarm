// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

const authState = {
  user: {
    id: 'owner-d3-1',
    mobileNumber: '+919999999911',
    fullName: 'Vikram Shinde',
    dairyId: 'dairy-d3-1111',
    dairyName: 'Sahyadri Cooperative Dairy',
    dairyCode: 'SAHY-01',
    centerId: 'center-1',
    centerName: 'Main Chilling Center',
    isPrimaryAdmin: true,
    role: 'DAIRY_OWNER',
    permissions: [
      'dispatch:read',
      'dispatch:manage',
      'sales:retail',
      'sales:read',
      'reports:dairy_read',
      'billing:manage',
    ],
    lastLoginAt: new Date().toISOString(),
    sessionToken: 'tok-d3-1',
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
import { I18nProvider } from '@/i18n/I18nContext'
import { MilkTankInventoryTab } from '@/pages/sales/MilkTankInventoryTab'

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    </I18nProvider>
  )
}

describe('D3 — Milk Tank/Batch Inventory & Reconciliation UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(api.hr, 'getAccessibleCenters').mockResolvedValue([
      { id: 'center-1', code: 'C01', name: 'Main Chilling Center' },
    ])
    vi.spyOn(api.milkInventory, 'listTanks').mockResolvedValue([
      {
        id: 'tank-1',
        organizationId: 'dairy-d3-1111',
        centerId: 'center-1',
        centerName: 'Main Chilling Center',
        tankCode: 'VAT-COW-01',
        tankName: 'Cow Chiller VAT 1',
        tankType: 'CHILLER_VAT',
        milkCategory: 'COW',
        measurementUnit: 'LITERS',
        capacityQuantity: 1000,
        currentQuantity: 120,
        heldQuantity: 10,
        availableQuantity: 110,
        weightedAvgCostPerUnit: 42.5,
        isActive: true,
      },
    ])
    vi.spyOn(api.milkInventory, 'listBatches').mockResolvedValue([
      {
        id: 'batch-1',
        centerId: 'center-1',
        tankId: 'tank-1',
        tankCode: 'VAT-COW-01',
        tankName: 'Cow Chiller VAT 1',
        batchCode: 'BCH-20260331-VAT-01',
        milkCategory: 'COW',
        measurementUnit: 'LITERS',
        businessDate: '2026-03-31',
        shiftType: 'MORNING',
        initialQuantity: 150,
        availableQuantity: 120,
        heldQuantity: 10,
        usableQuantity: 110,
        rejectedQuantity: 0,
        dispatchedQuantity: 25,
        wastageQuantity: 5,
        unitCost: 42.5,
        costBasisKnown: true,
        qualityStatus: 'CLEARED',
      },
    ])
    vi.spyOn(api.milkInventory, 'listMovements').mockResolvedValue([
      {
        id: 'mov-1',
        tankId: 'tank-1',
        tankCode: 'VAT-COW-01',
        batchId: 'batch-1',
        batchCode: 'BCH-20260331-VAT-01',
        movementType: 'COLLECTION_RECEIPT',
        direction: 'IN',
        quantity: 150,
        measurementUnit: 'LITERS',
        balanceAfter: 150,
        unitCost: 42.5,
        totalCostValue: 6375,
        isReversed: false,
        reason: 'Received verified morning shift intake',
        occurredAt: '2026-03-31T08:00:00.000Z',
      },
    ])
    vi.spyOn(api.milkInventory, 'getReconciliation').mockResolvedValue({
      tanks: [],
      allReconciled: true,
    })
  })

  afterEach(() => {
    cleanup()
  })

  it('renders reconciled tanks, batches, movements, and triggers physical stock verification', async () => {
    const verifySpy = vi.spyOn(api.milkInventory, 'verifyPhysicalStock').mockResolvedValue({
      varianceQuantity: -0.5,
    })

    renderWithQuery(<MilkTankInventoryTab />)

    await waitFor(() => {
      expect(screen.getByText('VAT-COW-01 — Cow Chiller VAT 1')).toBeInTheDocument()
    })

    expect(screen.getByText('All Milk Tanks Reconciled')).toBeInTheDocument()
    expect(screen.getByText('BCH-20260331-VAT-01')).toBeInTheDocument()
    expect(screen.getByText('COLLECTION_RECEIPT')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Physical Verify' }))
    const input = screen.getByLabelText('Physical Observed Closing Quantity')
    fireEvent.change(input, { target: { value: '119.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Record Verification' }))

    await waitFor(() => {
      expect(verifySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          tankId: 'tank-1',
          physicalObservedQuantity: 119.5,
        })
      )
    })
  })
})
