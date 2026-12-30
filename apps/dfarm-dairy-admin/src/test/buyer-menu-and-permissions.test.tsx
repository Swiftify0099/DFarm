// @vitest-environment jsdom
import React from 'react'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, waitFor, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Sidebar } from '@/components/layout/Sidebar'
import { BuyerManagement } from '@/pages/customers/BuyerManagement'
import { hasSessionPermission } from '@/utils/permissions'
import { getDefaultPermissionsForRole } from '@dfarm/shared-types'
import { I18nProvider, useTranslation } from '@/i18n/I18nContext'

const mockState = vi.hoisted(() => ({
  user: null as any,
  isFarmer: false,
  isPendingFarmer: false,
  isAuthenticated: true,
  hasOwnShop: false,
  apiBuyersList: vi.fn(),
  apiBuyersCreate: vi.fn(),
  apiCustomersPending: vi.fn(),
  apiDairyStoreAccess: vi.fn(),
}))

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockState.user,
    isAuthenticated: mockState.isAuthenticated,
    isFarmer: mockState.isFarmer,
    isPendingFarmer: mockState.isPendingFarmer,
    hasPermission: (perm: string) =>
      mockState.isFarmer ? false : hasSessionPermission(mockState.user?.permissions, perm),
  }),
}))

vi.mock('@/api', () => ({
  api: {
    customers: {
      getPending: () => mockState.apiCustomersPending(),
    },
    dairyStore: {
      getAccess: () => mockState.apiDairyStoreAccess(),
    },
    buyers: {
      list: (...args: any[]) => mockState.apiBuyersList(...args),
      create: (...args: any[]) => mockState.apiBuyersCreate(...args),
      getById: vi.fn(),
      suspend: vi.fn(),
      reactivate: vi.fn(),
    },
  },
}))

const BuyerRouteGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  if (mockState.isFarmer) return <Navigate to="/farmer/home" replace />
  const allowed =
    hasSessionPermission(mockState.user?.permissions, 'customers:buyer_read') ||
    hasSessionPermission(mockState.user?.permissions, 'customers:buyer_manage')
  if (!allowed) return <div>Permission Required</div>
  return <>{children}</>
}

const MarathiSwitch: React.FC = () => {
  const { setLang } = useTranslation()
  return (
    <button type="button" onClick={() => setLang('mr')}>
      Switch MR
    </button>
  )
}

function renderWithProviders(initialPath = '/dashboard', includeLangSwitch = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          {includeLangSwitch && <MarathiSwitch />}
          <Sidebar isOpen={true} onClose={() => {}} />
          <Routes>
            <Route path="/dashboard" element={<div>Dashboard View</div>} />
            <Route path="/farmer/home" element={<div>Farmer Home View</div>} />
            <Route
              path="/customers/buyers"
              element={
                <BuyerRouteGuard>
                  <BuyerManagement />
                </BuyerRouteGuard>
              }
            />
          </Routes>
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>
  )
}

describe('Priority 1 — Dairy Admin Buyer Management Sidebar, Route & Permission Hydration', () => {
  afterEach(() => {
    cleanup()
    try {
      localStorage.removeItem('dfarm_unified_lang')
    } catch {}
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mockState.isFarmer = false
    mockState.isPendingFarmer = false
    mockState.isAuthenticated = true
    mockState.hasOwnShop = false
    mockState.apiCustomersPending.mockResolvedValue([])
    mockState.apiDairyStoreAccess.mockImplementation(async () => ({
      organizationId: 'org-1',
      hasOwnShop: mockState.hasOwnShop,
      canRead: mockState.hasOwnShop,
      canManage: mockState.hasOwnShop,
      dairyStatus: 'ACTIVE',
    }))
    mockState.apiBuyersList.mockResolvedValue([])
    mockState.apiBuyersCreate.mockResolvedValue({
      success: true,
      isDuplicate: false,
      message: 'Milk Buyer registered successfully.',
      data: { buyerMembershipId: 'bm-new' },
    })
  })

  for (const role of ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN'] as const) {
    it(`shows Buyer Management (/customers/buyers) for ${role} using role default permissions`, async () => {
      mockState.user = {
        id: `u-${role}`,
        dairyId: 'org-1',
        dairyName: 'Sahyadri Dairy',
        actorType: 'STAFF',
        role,
        permissions: getDefaultPermissionsForRole(role),
      }
      renderWithProviders('/dashboard')
      const link = await screen.findByRole('link', { name: /Buyer Management/i })
      expect(link.getAttribute('href')).toBe('/customers/buyers')
    })
  }

  it('keeps Buyer Management visible regardless of hasOwnShop (false vs true)', async () => {
    mockState.user = {
      id: 'u-admin',
      dairyId: 'org-1',
      dairyName: 'Sahyadri Dairy',
      actorType: 'STAFF',
      role: 'DAIRY_ADMIN',
      permissions: getDefaultPermissionsForRole('DAIRY_ADMIN'),
    }

    mockState.hasOwnShop = false
    renderWithProviders('/dashboard')
    expect(await screen.findByRole('link', { name: /Buyer Management/i })).toBeTruthy()
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /Dairy Store Products/i })).toBeNull()
    })

    cleanup()
    mockState.hasOwnShop = true
    renderWithProviders('/dashboard')
    expect(await screen.findByRole('link', { name: /Buyer Management/i })).toBeTruthy()
    expect(await screen.findByRole('link', { name: /Dairy Store Products/i })).toBeTruthy()
  })

  it('renders Marathi label खरेदीदार व्यवस्थापन in Sidebar', async () => {
    mockState.user = {
      id: 'u-mr',
      dairyId: 'org-1',
      actorType: 'STAFF',
      role: 'PRIMARY_DAIRY_ADMIN',
      permissions: getDefaultPermissionsForRole('PRIMARY_DAIRY_ADMIN'),
    }
    renderWithProviders('/dashboard', true)
    fireEvent.click(screen.getByRole('button', { name: /Switch MR/i }))
    expect(await screen.findByRole('link', { name: /खरेदीदार व्यवस्थापन/i })).toBeTruthy()
  })

  it('shows view-only page with no Add Buyer action when user has only customers:buyer_read', async () => {
    mockState.user = {
      id: 'u-ro',
      dairyId: 'org-1',
      actorType: 'STAFF',
      role: 'DAIRY_ADMIN',
      permissions: ['customers:buyer_read'],
    }
    renderWithProviders('/customers/buyers')
    expect(await screen.findByRole('link', { name: /Buyer Management/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Add Buyer/i })).toBeNull()
  })

  it('allows user with customers:buyer_manage to open Add Milk Buyer modal and submit', async () => {
    mockState.user = {
      id: 'u-rw',
      dairyId: 'org-1',
      actorType: 'STAFF',
      role: 'DAIRY_ADMIN',
      permissions: ['customers:buyer_read', 'customers:buyer_manage'],
    }
    renderWithProviders('/customers/buyers')
    fireEvent.click(await screen.findByRole('button', { name: /\+ Add Buyer/i }))
    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'New Buyer' } })
    fireEvent.change(screen.getByLabelText(/Mobile Number/i), { target: { value: '9822098765' } })
    fireEvent.click(screen.getByRole('button', { name: /Register Milk Buyer/i }))
    await waitFor(() => {
      expect(mockState.apiBuyersCreate).toHaveBeenCalledWith({
        fullName: 'New Buyer',
        mobileNumber: '9822098765',
      })
    })
  })

  it('hides menu and blocks direct route when buyer permissions are revoked/missing', async () => {
    mockState.user = {
      id: 'u-revoked',
      dairyId: 'org-1',
      actorType: 'STAFF',
      role: 'PRIMARY_DAIRY_ADMIN',
      permissions: ['collections:read'],
    }
    renderWithProviders('/customers/buyers')
    expect(screen.queryByRole('link', { name: /Buyer Management/i })).toBeNull()
    expect(await screen.findByText(/Permission Required/i)).toBeTruthy()
  })

  it('does not expose Buyer Management to FARMER_CUSTOMER and redirects away from /customers/buyers', async () => {
    mockState.isFarmer = true
    mockState.user = {
      id: 'u-farmer',
      dairyId: 'org-1',
      actorType: 'CUSTOMER',
      role: 'FARMER_CUSTOMER',
      permissions: ['collections:read', 'ledger:read'],
    }
    renderWithProviders('/customers/buyers')
    expect(screen.queryByRole('link', { name: /Buyer Management/i })).toBeNull()
    expect(await screen.findByText('Farmer Home View')).toBeTruthy()
  })
})
