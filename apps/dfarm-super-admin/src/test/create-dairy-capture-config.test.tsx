// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'super-admin-1',
      fullName: 'Platform Owner',
      role: 'SUPER_ADMIN',
      mobileNumber: '+919999999999',
    },
    isAuthenticated: true,
    isLoading: false,
    hasPermission: () => true,
    hasAnyPermission: () => true,
  }),
}))

vi.mock('@/features/dairies/DairyLocationPicker', () => ({
  DairyLocationPicker: () => <div data-testid="mock-location-picker" />,
}))

import { CreateDairyModal } from '@/features/dairies/CreateDairyModal'
import { apiClient } from '@/api/client'

describe('Phase 11 Dairy Creation Capture Config Parity', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('locks Fat compulsory ON, supports independent SNF/Degree capture toggles & shift hours on creation', async () => {
    const createDairySpy = vi.spyOn(apiClient, 'createDairy').mockResolvedValue({
      dairy: {
        id: 'dairy-new-1',
        name: 'Sahyadri New Co-op',
        code: 'SAHYADRI',
        contact: { businessEmail: 'admin@sahyadri.org' },
        provisioningStatus: 'ACTIVE',
      } as any,
      admin: {
        id: 'adm-1',
        fullName: 'Rajesh Patil',
        mobile: '9822098765',
        email: 'admin@sahyadri.org',
      } as any,
      inviteLink: 'https://dfarm.test/invite/adm-1',
      emailDelivery: { status: 'DELIVERED', success: true },
    })

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <CreateDairyModal isOpen={true} onClose={vi.fn()} onSuccess={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>
    )

    // Fat must be visibly locked ON & disabled
    const fatEnabledCb = screen.getByLabelText(/Enabled \(Compulsory\)/i) as HTMLInputElement
    const fatCompulsoryCb = screen.getByLabelText(/Compulsory Capture/i) as HTMLInputElement
    expect(fatEnabledCb.checked).toBe(true)
    expect(fatEnabledCb.disabled).toBe(true)
    expect(fatCompulsoryCb.checked).toBe(true)
    expect(fatCompulsoryCb.disabled).toBe(true)

    // Toggle SNF OFF and Degree (CLR) ON independently
    const captureEnabledCbs = screen.getAllByLabelText(/Capture Enabled/i) as HTMLInputElement[]
    expect(captureEnabledCbs).toHaveLength(2)
    fireEvent.click(captureEnabledCbs[0]) // SNF OFF
    fireEvent.click(captureEnabledCbs[1]) // Degree ON

    // Fill required Step 1 fields
    fireEvent.change(screen.getByLabelText(/Dairy Business Name/i), { target: { value: 'Sahyadri New Co-op' } })
    fireEvent.change(screen.getByLabelText(/Business Contact Phone/i), { target: { value: '02347221100' } })
    fireEvent.change(screen.getByLabelText(/Primary Admin \/ Business Email/i), { target: { value: 'admin@sahyadri.org' } })
    fireEvent.change(screen.getByLabelText(/Premises \/ Street Address/i), { target: { value: 'Survey No 42 Chilling Road' } })
    fireEvent.change(screen.getByLabelText(/District/i), { target: { value: 'Sangli' } })
    fireEvent.change(screen.getByLabelText(/Pincode/i), { target: { value: '415311' } })
    fireEvent.click(screen.getByRole('radio', { name: /YES – Dairy-Owned Shop/i }))

    fireEvent.click(screen.getByRole('button', { name: /Next: Assign Primary Admin/i }))

    await waitFor(() => {
      expect(screen.getByLabelText(/Primary Dairy Admin Full Name/i)).toBeTruthy()
    })

    fireEvent.change(screen.getByLabelText(/Primary Dairy Admin Full Name/i), { target: { value: 'Rajesh Patil' } })
    fireEvent.change(screen.getByLabelText(/Primary Admin Mobile Number/i), { target: { value: '9822098765' } })
    fireEvent.click(screen.getByRole('button', { name: /Provision Dairy & Dispatch Invite/i }))

    await waitFor(() => {
      expect(createDairySpy).toHaveBeenCalledTimes(1)
    })

    expect(createDairySpy.mock.calls[0][0].hasOwnShop).toBe(true)
    expect(createDairySpy.mock.calls[0][0].measurementConfig).toEqual(
      expect.objectContaining({
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: false,
        snfRequired: false,
        degreeEnabled: true,
        degreeRequired: false,
        morningShiftStartHour: 5,
        morningShiftEndHour: 14,
      })
    )
  })
})
