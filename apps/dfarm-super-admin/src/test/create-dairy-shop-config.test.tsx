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

function fillStep1Basics() {
  fireEvent.change(screen.getByLabelText(/Dairy Business Name/i), { target: { value: 'Kolhapur Fresh Co-op' } })
  fireEvent.change(screen.getByLabelText(/Business Contact Phone/i), { target: { value: '02312654321' } })
  fireEvent.change(screen.getByLabelText(/Primary Admin \/ Business Email/i), { target: { value: 'admin@kolhapur.org' } })
  fireEvent.change(screen.getByLabelText(/Premises \/ Street Address/i), { target: { value: 'Plot 12 Milk Estate' } })
  fireEvent.change(screen.getByLabelText(/District/i), { target: { value: 'Kolhapur' } })
  fireEvent.change(screen.getByLabelText(/Pincode/i), { target: { value: '416001' } })
}

describe('Prompt 2 — Super Admin Create Dairy own-shop configuration', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('requires explicit YES/NO selection with neither option pre-selected', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <CreateDairyModal isOpen={true} onClose={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>
    )

    const yesRadio = screen.getByRole('radio', { name: /YES – Dairy-Owned Shop/i }) as HTMLInputElement
    const noRadio = screen.getByRole('radio', { name: /NO – DFarm Store Only/i }) as HTMLInputElement
    expect(yesRadio.checked).toBe(false)
    expect(noRadio.checked).toBe(false)

    fillStep1Basics()
    fireEvent.click(screen.getByRole('button', { name: /Next: Assign Primary Admin/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/select whether this Dairy has its own shop/i)
    })
    // Still on Step 1
    expect(screen.queryByLabelText(/Primary Dairy Admin Full Name/i)).toBeNull()
  })

  it('submits hasOwnShop: false when NO – DFarm Store Only is chosen', async () => {
    const spy = vi.spyOn(apiClient, 'createDairy').mockResolvedValue({
      dairy: {
        id: 'dairy-no-1',
        name: 'Kolhapur Fresh Co-op',
        code: 'DF-KOL-1001',
        hasOwnShop: false,
        contact: { businessEmail: 'admin@kolhapur.org' },
        provisioningStatus: 'ACTIVE',
      } as any,
      admin: {
        id: 'adm-no-1',
        fullName: 'Anita Joshi',
        mobile: '9822011223',
        email: 'admin@kolhapur.org',
      } as any,
      inviteLink: 'https://dfarm.test/invite/adm-no-1',
      emailDelivery: { status: 'DELIVERED', success: true },
    })

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <CreateDairyModal isOpen={true} onClose={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>
    )

    fillStep1Basics()
    fireEvent.click(screen.getByRole('radio', { name: /NO – DFarm Store Only/i }))
    fireEvent.click(screen.getByRole('button', { name: /Next: Assign Primary Admin/i }))

    await waitFor(() => {
      expect(screen.getByLabelText(/Primary Dairy Admin Full Name/i)).toBeTruthy()
    })

    fireEvent.change(screen.getByLabelText(/Primary Dairy Admin Full Name/i), { target: { value: 'Anita Joshi' } })
    fireEvent.change(screen.getByLabelText(/Primary Admin Mobile Number/i), { target: { value: '9822011223' } })
    fireEvent.click(screen.getByRole('button', { name: /Provision Dairy & Dispatch Invite/i }))

    await waitFor(() => {
      expect(spy).toHaveBeenCalledTimes(1)
    })
    expect(spy.mock.calls[0][0].hasOwnShop).toBe(false)
  })
})
