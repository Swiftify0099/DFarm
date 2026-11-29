import React from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { apiClient } from '@/api/client'
import { storage } from '@/services/storage'
import { HardwareInventoryPage } from '@/features/hardware/HardwareInventoryPage'
import { AmcManagementPage } from '@/features/amc/AmcManagementPage'
import {
  TEST_AMC_PLANS,
  TEST_AMC_SUBSCRIPTIONS,
  TEST_DAIRIES,
  TEST_HARDWARE_DEVICES,
  mockJsonResponse,
} from './fixtures/superAdminFixtures'

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
      },
    },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>{ui}</BrowserRouter>
    </QueryClientProvider>
  )
}

describe('Hardware Inventory & AMC Management (Real apiClient)', () => {
  beforeEach(() => {
    storage.clear()
    vi.restoreAllMocks()
  })

  it('lists, registers, assigns, updates, and unassigns hardware via backend API', async () => {
    const newDevice = {
      ...TEST_HARDWARE_DEVICES[0],
      id: 'hw-new-002',
      serialNumber: 'SN-TEST-8899',
      status: 'AVAILABLE' as const,
      assignedDairyId: null,
      assignedDairyName: null,
    }

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: TEST_HARDWARE_DEVICES }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: newDevice }))
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          data: { ...newDevice, status: 'ASSIGNED', assignedDairyId: 'dairy_bmt_0001' },
        })
      )
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          data: { ...newDevice, status: 'MAINTENANCE', assignedDairyId: 'dairy_bmt_0001' },
        })
      )
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          data: { ...newDevice, status: 'AVAILABLE', assignedDairyId: null },
        })
      )

    const devices = await apiClient.getHardware()
    expect(devices).toHaveLength(1)
    expect(devices[0].serialNumber).toBe('ANALYZER-MA-800-01')

    const created = await apiClient.registerHardware({
      deviceCategory: 'ANALYZER',
      serialNumber: 'SN-TEST-8899',
      manufacturer: 'Lactoscan',
      model: 'Combo Pro',
    })
    expect(created.status).toBe('AVAILABLE')

    const assigned = await apiClient.assignHardware(created.id, 'dairy_bmt_0001', 'Assigned to center')
    expect(assigned.status).toBe('ASSIGNED')
    expect(assigned.assignedDairyId).toBe('dairy_bmt_0001')

    const maintained = await apiClient.updateHardwareStatus(created.id, 'MAINTENANCE', 'Calibration')
    expect(maintained.status).toBe('MAINTENANCE')

    const unassigned = await apiClient.unassignHardware(created.id, 'Returned')
    expect(unassigned.status).toBe('AVAILABLE')
    expect(unassigned.assignedDairyId).toBeNull()
  })

  it('manages AMC plans and verifies Razorpay subscriptions via backend API', async () => {
    const newPlan = { ...TEST_AMC_PLANS[0], id: 'amc-plan-new', name: 'Enterprise SLA Plan' }
    const pendingSub = {
      ...TEST_AMC_SUBSCRIPTIONS[0],
      id: 'amc-sub-new',
      planId: newPlan.id,
      status: 'PENDING_PAYMENT' as const,
      paymentStatus: 'UNPAID' as const,
      razorpayPaymentId: null,
    }

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: TEST_AMC_PLANS }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: newPlan }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: pendingSub }))
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          data: { ...pendingSub, status: 'ACTIVE', paymentStatus: 'PAID', razorpayPaymentId: 'pay_test_123' },
        })
      )

    const plans = await apiClient.getAmcPlans()
    expect(plans.length).toBeGreaterThan(0)

    const createdPlan = await apiClient.createAmcPlan({
      name: 'Enterprise SLA Plan',
      durationMonths: 12,
      priceInr: 120000,
    })
    expect(createdPlan.id).toBe('amc-plan-new')

    const sub = await apiClient.createAmcSubscription({
      dairyId: 'dairy_bmt_0001',
      planId: createdPlan.id,
      startDate: '2026-04-01',
    })
    expect(sub.status).toBe('PENDING_PAYMENT')

    const verified = await apiClient.verifyAmcPayment(sub.id, 'pay_test_123', 'sig_test_valid')
    expect(verified.status).toBe('ACTIVE')
  })

  it('propagates backend errors for duplicate hardware serials and invalid AMC payment signatures', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ error: 'Serial number ANALYZER-MA-800-01 already registered' }, 409))
      .mockResolvedValueOnce(mockJsonResponse({ error: 'Invalid Razorpay signature' }, 400))

    await expect(
      apiClient.registerHardware({
        deviceCategory: 'ANALYZER',
        serialNumber: 'ANALYZER-MA-800-01',
        manufacturer: 'Lactoscan',
        model: 'Combo Pro',
      })
    ).rejects.toThrow(/already registered/i)

    await expect(
      apiClient.verifyAmcPayment('amc-sub-new', 'pay_bad', 'sig_bad')
    ).rejects.toThrow(/Invalid Razorpay signature/i)
  })

  it('renders HardwareInventoryPage with live API data', async () => {
    vi.spyOn(apiClient, 'getHardware').mockResolvedValue(TEST_HARDWARE_DEVICES)
    vi.spyOn(apiClient, 'getDairies').mockResolvedValue(TEST_DAIRIES)
    renderWithProviders(<HardwareInventoryPage />)

    expect(screen.getByText('Central Hardware Inventory & Allocation')).toBeInTheDocument()
    expect(screen.getByText('Register Hardware Unit')).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByText('ANALYZER-MA-800-01')).toBeInTheDocument()
      expect(screen.getByText('Baramati Milk Union')).toBeInTheDocument()
    })
  })

  it('renders AmcManagementPage with live API plans and subscriptions', async () => {
    vi.spyOn(apiClient, 'getAmcPlans').mockResolvedValue(TEST_AMC_PLANS)
    vi.spyOn(apiClient, 'getAmcSubscriptions').mockResolvedValue(TEST_AMC_SUBSCRIPTIONS)
    vi.spyOn(apiClient, 'getDairies').mockResolvedValue(TEST_DAIRIES)
    renderWithProviders(<AmcManagementPage />)

    expect(screen.getByText('AMC & Service Management')).toBeInTheDocument()
    expect(screen.getByText('New Plan')).toBeInTheDocument()
    expect(screen.getByText('Assign AMC')).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getAllByText('Standard Annual AMC').length).toBeGreaterThan(0)
      expect(screen.getByText('Baramati Milk Union')).toBeInTheDocument()
    })
  })
})
