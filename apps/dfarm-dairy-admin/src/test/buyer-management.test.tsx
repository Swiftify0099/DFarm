// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'admin-1',
      dairyId: 'org-1',
      dairyName: 'Sahyadri Co-op',
      fullName: 'Dairy Admin',
      role: 'DAIRY_ADMIN',
      permissions: ['customers:buyer_read', 'customers:buyer_manage'],
    },
    isAuthenticated: true,
    hasPermission: (perm: string) =>
      perm === 'customers:buyer_read' || perm === 'customers:buyer_manage',
  }),
}))

import { BuyerManagement } from '@/pages/customers/BuyerManagement'
import { api } from '@/api'

describe('Prompt 2 — Dairy Admin Buyer Management UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('asks ONLY Full Name and Mobile Number, creates buyer, and shows duplicate notice', async () => {
    vi.spyOn(api.buyers, 'list').mockResolvedValue([
      {
        id: 'bm-1',
        buyerMembershipId: 'bm-1',
        globalCustomerId: 'g-1',
        organizationId: 'org-1',
        displayName: 'Kavita Buyer',
        maskedMobile: '+91 ******1234',
        role: 'MILK_BUYER',
        membershipStatus: 'ACTIVE',
        phoneVerified: false,
        createdAt: '2026-12-30T10:00:00.000Z',
        updatedAt: '2026-12-30T10:00:00.000Z',
      },
    ])

    const createSpy = vi.spyOn(api.buyers, 'create').mockResolvedValue({
      success: true,
      isDuplicate: true,
      message: 'Buyer is already registered with this Dairy.',
      data: { id: 'bm-1' },
    })

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <BuyerManagement />
        </MemoryRouter>
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('Kavita Buyer')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: /\+ Add Buyer/i }))

    // Strictly Full Name & Mobile Number ONLY (no Farmer fields)
    expect(screen.getByLabelText(/Full Name/i)).toBeTruthy()
    expect(screen.getByLabelText(/Mobile Number/i)).toBeTruthy()
    expect(screen.queryByLabelText(/IFSC/i)).toBeNull()
    expect(screen.queryByLabelText(/RFID/i)).toBeNull()
    expect(screen.queryByLabelText(/Animal/i)).toBeNull()
    expect(screen.queryByLabelText(/Face/i)).toBeNull()
    expect(screen.queryByLabelText(/Farmer Code/i)).toBeNull()

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Kavita Buyer' } })
    fireEvent.change(screen.getByLabelText(/Mobile Number/i), { target: { value: '9822011234' } })
    fireEvent.click(screen.getByRole('button', { name: /Register Milk Buyer/i }))

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        fullName: 'Kavita Buyer',
        mobileNumber: '9822011234',
      })
    })

    await waitFor(() => {
      expect(screen.getByText('Buyer is already registered with this Dairy.')).toBeTruthy()
    })
  })
})
