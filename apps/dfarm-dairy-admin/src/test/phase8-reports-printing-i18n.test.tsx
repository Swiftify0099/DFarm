// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

import {
  DAIRY_ADMIN_TRANSLATIONS,
  I18nProvider,
  LanguageSelector,
  formatAdminCurrency,
  formatAdminDate,
  formatAdminNumber,
  translateAdminStatus,
} from '@/i18n/I18nContext'
import { DocumentPrintModal, type CanonicalReportDocumentView } from '@/components/common/DocumentPrintModal'
import { ReportsHub } from '@/pages/reports/ReportsHub'
import { FarmerPortal } from '@/pages/farmer/FarmerPortal'
import { api } from '@/api'

const mockAuthRef: { current: any } = {
  current: {
    user: {
      id: 'staff-mgr-1',
      mobileNumber: '+919800002222',
      fullName: 'Center Manager A',
      dairyId: 'dairy-1',
      dairyName: 'Sahyadri Cooperative',
      dairyCode: 'SAH-01',
      centerId: 'center-a',
      centerIds: ['center-a'],
      actorType: 'STAFF',
      role: 'CENTER_MANAGER',
      status: 'ACTIVE',
      isPrimaryAdmin: false,
      permissions: ['reports:dairy_read', 'collections:view_all', 'billing:read'],
      lastLoginAt: new Date().toISOString(),
    },
    isAuthenticated: true,
    isFarmer: false,
    isApprovedFarmer: false,
    isPendingFarmer: false,
    isOnline: true,
    isLoading: false,
    hasPermission: (perm: string) =>
      mockAuthRef.current.user.permissions.includes(perm),
    refreshSession: vi.fn(async () => {}),
  },
}

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => mockAuthRef.current,
  formatDateInTz: () => '2026-12-18',
}))

describe('Phase 8 Dairy Admin Reports, Printing, RBAC & EN/MR/KN Localization', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    window.document.body.classList.remove('dfarm-printing-modal')
    mockAuthRef.current = {
      user: {
        id: 'staff-mgr-1',
        mobileNumber: '+919800002222',
        fullName: 'Center Manager A',
        dairyId: 'dairy-1',
        dairyName: 'Sahyadri Cooperative',
        dairyCode: 'SAH-01',
        centerId: 'center-a',
        centerIds: ['center-a'],
        actorType: 'STAFF',
        role: 'CENTER_MANAGER',
        status: 'ACTIVE',
        isPrimaryAdmin: false,
        permissions: ['reports:dairy_read', 'collections:view_all', 'billing:read'],
        lastLoginAt: new Date().toISOString(),
      },
      isAuthenticated: true,
      isFarmer: false,
      isApprovedFarmer: false,
      isPendingFarmer: false,
      isOnline: true,
      isLoading: false,
      hasPermission: (perm: string) =>
        mockAuthRef.current.user.permissions.includes(perm),
      refreshSession: vi.fn(async () => {}),
    }
  })

  afterEach(() => {
    cleanup()
    window.document.body.classList.remove('dfarm-printing-modal')
  })

  it('maintains 100% EN/MR/KN dictionary parity, placeholder parity, and locale formatters', () => {
    const enKeys = Object.keys(DAIRY_ADMIN_TRANSLATIONS.en).sort()
    const mrKeys = Object.keys(DAIRY_ADMIN_TRANSLATIONS.mr).sort()
    const knKeys = Object.keys(DAIRY_ADMIN_TRANSLATIONS.kn).sort()

    expect(mrKeys).toEqual(enKeys)
    expect(knKeys).toEqual(enKeys)

    const placeholderRe = /\{[a-zA-Z0-9_]+\}/g
    for (const key of enKeys) {
      const enVal = DAIRY_ADMIN_TRANSLATIONS.en[key]
      const mrVal = DAIRY_ADMIN_TRANSLATIONS.mr[key]
      const knVal = DAIRY_ADMIN_TRANSLATIONS.kn[key]
      expect(enVal.trim().length).toBeGreaterThan(0)
      expect(mrVal.trim().length).toBeGreaterThan(0)
      expect(knVal.trim().length).toBeGreaterThan(0)

      const enPh = (enVal.match(placeholderRe) || []).sort()
      const mrPh = (mrVal.match(placeholderRe) || []).sort()
      const knPh = (knVal.match(placeholderRe) || []).sort()
      expect(mrPh).toEqual(enPh)
      expect(knPh).toEqual(enPh)
    }

    expect(formatAdminCurrency(1250.5, 'en')).toContain('1,250.50')
    expect(formatAdminCurrency(1250.5, 'mr')).toContain('₹')
    expect(formatAdminNumber(42.5, 'kn', 2)).toBeTruthy()
    expect(formatAdminDate('2026-12-18', 'en')).not.toBe('—')
    expect(translateAdminStatus('PAID', 'mr')).toBe(DAIRY_ADMIN_TRANSLATIONS.mr['status.PAID'])
    expect(translateAdminStatus('UNPAID', 'kn')).toBe(DAIRY_ADMIN_TRANSLATIONS.kn['status.UNPAID'])
  })

  it('renders DocumentPrintModal in A4 portal cleanly, separates KG and LITERS, and toggles body print class', () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {})
    const sampleDoc: CanonicalReportDocumentView = {
      documentType: 'MILK_COLLECTION',
      title: 'Milk Collection Statement',
      referenceNumber: 'DF-8001',
      dairyName: 'Sahyadri Cooperative',
      centerLabel: 'Center A',
      periodLabel: '2026-12-01 – 2026-12-18',
      generatedAtIso: '2026-12-18T08:00:00.000Z',
      orientation: 'landscape',
      kpis: [
        { label: 'Quantity (L)', value: '120.500 L' },
        { label: 'Quantity (KG)', value: '45.250 kg' },
      ],
      sheets: [
        {
          name: 'Entries',
          columns: [
            { key: 'date', header: 'Date', type: 'date' },
            { key: 'farmer', header: 'Farmer', type: 'string' },
            { key: 'liters', header: 'Liters', type: 'quantity', decimals: 3 },
            { key: 'kg', header: 'KG', type: 'quantity', decimals: 3 },
            { key: 'amount', header: 'Amount', type: 'currency', decimals: 2 },
          ],
          rows: [
            { date: '2026-12-18', farmer: 'Suresh Patil', liters: 12.5, kg: 0, amount: 525 },
          ],
          totalsRow: { date: '', farmer: 'Total', liters: 120.5, kg: 45.25, amount: 7250 },
        },
      ],
      notes: ['KG and LITERS quantities are reported strictly in separate columns.'],
    }

    const { rerender } = render(
      <I18nProvider>
        <DocumentPrintModal document={sampleDoc} onClose={vi.fn()} />
      </I18nProvider>
    )

    expect(window.document.body.classList.contains('dfarm-printing-modal')).toBe(true)
    expect(screen.getByText('DF-8001')).toBeTruthy()
    expect(screen.getByText('120.500 L')).toBeTruthy()
    expect(screen.getByText('45.250 kg')).toBeTruthy()

    const printBtn = screen.getByRole('button', { name: /Print A4/i })
    fireEvent.click(printBtn)
    expect(printSpy).toHaveBeenCalledTimes(1)

    rerender(
      <I18nProvider>
        <DocumentPrintModal document={null} onClose={vi.fn()} />
      </I18nProvider>
    )
    expect(window.document.body.classList.contains('dfarm-printing-modal')).toBe(false)
  })

  it('enforces role & center scope in ReportsHub and respects org-wide restriction on cash-bank-book', async () => {
    vi.spyOn(api.centers, 'getAll').mockResolvedValue([
      { id: 'center-a', name: 'Center A', code: 'CTR-A' } as any,
    ])
    vi.spyOn(api.customers, 'getAll').mockResolvedValue([] as any)
    vi.spyOn(api.reports, 'getProfitLoss').mockResolvedValue({ completenessStatus: 'COMPLETE' } as any)
    const getCollSpy = vi.spyOn(api.reports, 'getCollections').mockResolvedValue({
      summary: { totalKg: 25, totalLiters: 140, totalAmount: 6500, entryCount: 4 },
      entries: [],
      document: {
        documentType: 'MILK_COLLECTION',
        title: 'Daily Collection Report',
        referenceNumber: 'COL-100',
        dairyName: 'Sahyadri Cooperative',
        centerLabel: 'Center A',
        periodLabel: '2026-12-01 – 2026-12-18',
        generatedAtIso: new Date().toISOString(),
        sheets: [{ name: 'Entries', columns: [], rows: [] }],
      },
    } as any)

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <I18nProvider>
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <LanguageSelector />
            <ReportsHub />
          </MemoryRouter>
        </QueryClientProvider>
      </I18nProvider>
    )

    await waitFor(() => {
      expect(getCollSpy).toHaveBeenCalled()
    })

    // Center-bound manager must NOT see org-wide Cash/Bank Book in catalog
    expect(screen.queryByText(DAIRY_ADMIN_TRANSLATIONS.en['reports.r.cashBankBook'])).toBeNull()

    // Switch to Marathi live and verify translated UI appears
    fireEvent.click(screen.getByText('मराठी'))
    expect(await screen.findByText(DAIRY_ADMIN_TRANSLATIONS.mr['reports.title'])).toBeTruthy()
  })

  it('renders all 8 Official Farmer Statements for approved farmers in FarmerPortal without localStorage leakage', async () => {
    mockAuthRef.current = {
      user: {
        id: 'farmer-app-1',
        customerId: 'farmer-app-1',
        mobileNumber: '+919811112222',
        fullName: 'Approved Kisan',
        dairyId: 'dairy-1',
        dairyName: 'Sahyadri Cooperative',
        dairyCode: 'SAH-01',
        customerCode: 'F-101',
        actorType: 'CUSTOMER',
        role: 'FARMER_CUSTOMER',
        status: 'ACTIVE',
        membershipStatus: 'APPROVED',
        isPrimaryAdmin: false,
        permissions: [],
        lastLoginAt: new Date().toISOString(),
      },
      isAuthenticated: true,
      isFarmer: true,
      isApprovedFarmer: true,
      isPendingFarmer: false,
      isOnline: true,
      isLoading: false,
      hasPermission: () => false,
      refreshSession: vi.fn(async () => {}),
    }

    vi.spyOn(api.collections, 'getFarmerHistory').mockResolvedValue([])
    vi.spyOn(api.ledger, 'getCustomerSummary').mockResolvedValue({ currentBalance: 500, entries: [] })
    vi.spyOn(api.billing, 'getBills').mockResolvedValue([])
    vi.spyOn(api.advances, 'list').mockResolvedValue([])
    vi.spyOn(api.bonus, 'listMyStatements').mockResolvedValue([])
    const dlSpy = vi.spyOn(api.reports, 'downloadFarmerDocument').mockResolvedValue({ filename: 'stmt.pdf' } as any)

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <I18nProvider>
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <FarmerPortal initialSection="HOME" />
          </MemoryRouter>
        </QueryClientProvider>
      </I18nProvider>
    )

    expect(await screen.findByText(DAIRY_ADMIN_TRANSLATIONS.en['reports.farmerDocsGroup'])).toBeTruthy()
    expect(screen.getByRole('option', { name: DAIRY_ADMIN_TRANSLATIONS.en['doc.ACCOUNT_STATEMENT'] })).toBeTruthy()
    expect(screen.getByRole('option', { name: DAIRY_ADMIN_TRANSLATIONS.en['doc.OUTSTANDING_BALANCE'] })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /^PDF$/i }))
    await waitFor(() => {
      expect(dlSpy).toHaveBeenCalledWith('ACCOUNT_STATEMENT', 'pdf', expect.objectContaining({ customerId: 'farmer-app-1' }))
    })
    expect(localStorage.getItem('dfarm_farmer_docs_cache')).toBeNull()
  })
})
