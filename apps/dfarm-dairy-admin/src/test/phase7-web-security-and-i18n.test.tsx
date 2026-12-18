// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

import { DAIRY_ADMIN_TRANSLATIONS, I18nProvider, LanguageSelector } from '@/i18n/I18nContext'
import {
  clearStoredAuth,
  getStoredAuth,
  setStoredAuth,
  ApiError,
} from '@/api/client'
import { api } from '@/api'
import {
  hasSessionPermission,
  resolveWebStaffDataScope,
} from '@/utils/permissions'
import { FarmerPortal } from '@/pages/farmer/FarmerPortal'

const mockedAuthState = {
  user: {
    id: 'cust-pending-1',
    mobileNumber: '+919800001111',
    fullName: 'Pending Kisan',
    dairyId: 'dairy-1',
    dairyName: 'Sahyadri Cooperative',
    dairyCode: 'SAH-01',
    customerCode: 'F-901',
    actorType: 'CUSTOMER' as const,
    role: 'FARMER_CUSTOMER' as const,
    status: 'PENDING_APPROVAL' as const,
    membershipStatus: 'PENDING_APPROVAL',
    isPrimaryAdmin: false,
    permissions: [],
    lastLoginAt: new Date().toISOString(),
    sessionToken: 'tok-pending',
  },
  isAuthenticated: true,
  isFarmer: true,
  isApprovedFarmer: false,
  isPendingFarmer: true,
  isOnline: true,
  isLoading: false,
  hasPermission: () => false,
  refreshSession: vi.fn(async () => {}),
}

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => mockedAuthState,
  formatDateInTz: () => '2026-12-17',
}))

describe('Phase 7 Web Security, RBAC Scope & EN/MR/KN Localization Parity', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    clearStoredAuth()
  })

  afterEach(() => {
    cleanup()
    clearStoredAuth()
  })

  it('maintains complete EN, MR, and KN translation key parity with non-empty values', () => {
    const enKeys = Object.keys(DAIRY_ADMIN_TRANSLATIONS.en).sort()
    const mrKeys = Object.keys(DAIRY_ADMIN_TRANSLATIONS.mr).sort()
    const knKeys = Object.keys(DAIRY_ADMIN_TRANSLATIONS.kn).sort()

    expect(mrKeys).toEqual(enKeys)
    expect(knKeys).toEqual(enKeys)
    for (const k of enKeys) {
      expect(DAIRY_ADMIN_TRANSLATIONS.en[k].trim().length).toBeGreaterThan(0)
      expect(DAIRY_ADMIN_TRANSLATIONS.mr[k].trim().length).toBeGreaterThan(0)
      expect(DAIRY_ADMIN_TRANSLATIONS.kn[k].trim().length).toBeGreaterThan(0)
    }

    render(
      <I18nProvider>
        <LanguageSelector />
      </I18nProvider>
    )
    expect(screen.getByText('EN')).toBeTruthy()
    expect(screen.getByText('मराठी')).toBeTruthy()
    fireEvent.click(screen.getByText('ಕನ್ನಡ'))
    expect(localStorage.getItem('dfarm_unified_lang')).toBe('kn')
  })

  it('never writes plaintext tokens or user PII to localStorage and scrubs legacy keys', () => {
    localStorage.setItem('dfarm_admin_session_token', 'legacy-leak-tok')
    localStorage.setItem('dfarm_admin_refresh_token', 'legacy-leak-ref')
    localStorage.setItem('dfarm_admin_user_data', '{"id":"old"}')
    localStorage.setItem('dfarm_unified_collection_offline_queue_v1', '[{"weight":10}]')

    setStoredAuth(
      'jwt-access-secret',
      'dairy-uuid-1',
      { id: 'u-1', role: 'DAIRY_OWNER', dairyId: 'dairy-uuid-1', permissions: ['billing:read'] },
      'jwt-refresh-secret'
    )

    expect(localStorage.getItem('dfarm_admin_session_token')).toBeNull()
    expect(localStorage.getItem('dfarm_admin_refresh_token')).toBeNull()
    expect(localStorage.getItem('dfarm_admin_tenant_id')).toBeNull()
    expect(localStorage.getItem('dfarm_admin_user_data')).toBeNull()
    expect(localStorage.getItem('dfarm_unified_collection_offline_queue_v1')).toBeNull()
    // When WebCrypto is unavailable in jsdom test env, plaintext sessionStorage also remains absent (memory-only fail-safe)
    const rawSess = sessionStorage.getItem('dfarm_admin_sec_session_v1') || ''
    expect(rawSess).not.toContain('jwt-access-secret')
    expect(rawSess).not.toContain('jwt-refresh-secret')

    expect(getStoredAuth().token).toBe('jwt-access-secret')
    clearStoredAuth()
    expect(getStoredAuth().token).toBeNull()
  })

  it('rejects permission escalation by role label alone and restricts center-bound staff to assigned centers', () => {
    expect(hasSessionPermission([], 'billing:manage')).toBe(false)
    expect(hasSessionPermission(['ALL'], 'dairy:manage_staff')).toBe(false)
    expect(hasSessionPermission(['billing:manage'], 'billing:manage')).toBe(true)

    const emptyOwnerScope = resolveWebStaffDataScope({
      actorType: 'STAFF',
      role: 'DAIRY_OWNER',
      permissions: [],
      centerId: null,
      centerIds: [],
    })
    expect(emptyOwnerScope.isOrganizationWide).toBe(false)
    expect(emptyOwnerScope.scopeStatus).toBe('CENTER_UNASSIGNED')

    const operatorScope = resolveWebStaffDataScope(
      {
        actorType: 'STAFF',
        role: 'COLLECTION_OPERATOR',
        permissions: ['collections:intake'],
        centerId: 'center-a',
        centerIds: ['center-a'],
      },
      'center-b'
    )
    expect(operatorScope.isOrganizationWide).toBe(false)
    expect(operatorScope.canSwitchCenters).toBe(false)
    expect(operatorScope.effectiveCenterId).toBe('center-a')
  })

  it('blocks feed inventory calls fail-closed when browser is offline without IndexedDB fallback', async () => {
    setStoredAuth('tok-online', 'dairy-1', { id: 'u-1', role: 'INVENTORY_MANAGER' })
    const spyOnLine = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
    try {
      await expect(api.feed.getProducts()).rejects.toBeInstanceOf(ApiError)
      await expect(
        api.feed.recordSale(
          { customerId: 'c1', productId: 'p1', quantity: 1, paymentMode: 'LEDGER_DEBIT' },
          'Manager'
        )
      ).rejects.toMatchObject({ code: 'OFFLINE_ACTION_BLOCKED' })
    } finally {
      spyOnLine.mockRestore()
    }
  })

  it('renders Pending Approval restriction in FarmerPortal without querying active farmer endpoints', async () => {
    const colSpy = vi.spyOn(api.collections, 'getFarmerHistory').mockResolvedValue([])
    const ledgerSpy = vi.spyOn(api.ledger, 'getCustomerSummary').mockResolvedValue({})
    const billsSpy = vi.spyOn(api.billing, 'getBills').mockResolvedValue([])

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <FarmerPortal initialSection="HOME" />
        </MemoryRouter>
      </QueryClientProvider>
    )

    expect(await screen.findByText(/Dairy Membership Status: PENDING_APPROVAL/i)).toBeTruthy()
    expect(colSpy).not.toHaveBeenCalled()
    expect(ledgerSpy).not.toHaveBeenCalled()
    expect(billsSpy).not.toHaveBeenCalled()
  })
})
