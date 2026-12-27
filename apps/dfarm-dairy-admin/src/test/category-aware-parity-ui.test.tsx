// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

const mockUser = {
  id: 'admin-parity-1',
  mobileNumber: '+919999999999',
  fullName: 'Vikram Deshmukh',
  dairyId: 'dairy-parity-uuid',
  dairyName: 'Sahyadri Parity Dairy',
  dairyCode: 'SPD-01',
  isPrimaryAdmin: true,
  role: 'PRIMARY_DAIRY_ADMIN' as const,
  permissions: ['rate_charts:manage', 'CREATE_RATE_CHART', 'VIEW_RATE_CHARTS'],
  lastLoginAt: new Date().toISOString(),
  sessionToken: 'tok-parity',
}

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isAuthenticated: true,
    timezone: 'Asia/Kolkata',
    serverBusinessDate: '2026-12-20',
    hasPermission: () => true,
    refreshSession: vi.fn(),
    setLiveAmcEntitlement: vi.fn(),
    amcEntitlement: null,
  }),
  formatDateInTz: () => '2026-12-20',
}))

import { DairyProfilePage } from '@/pages/profile/DairyProfile'
import { RateChartManagement } from '@/pages/rate-charts/RateChartManagement'
import { api } from '@/api'

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  )
}

describe('Phase 11 Admin UI Parity: Fat Locked ON, Independent Toggles, Simultaneous Category Charts', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(api.centers, 'getAll').mockResolvedValue([{ id: 'center-a', name: 'Vita Center' } as any])
    vi.spyOn(api.dairyConfig, 'getProfile').mockResolvedValue({
      id: mockUser.dairyId,
      name: mockUser.dairyName,
      timezone: 'Asia/Kolkata',
      contact: { businessPhone: '+919999999999', businessEmail: 'admin@sahyadri.org' },
    } as any)
    vi.spyOn(api.dairyConfig, 'getEntitlement').mockResolvedValue(null as any)
    vi.spyOn(api.snfFormula, 'get').mockResolvedValue({ active: {}, history: [] } as any)
    vi.spyOn(api.sales, 'getRates').mockResolvedValue({ active: [], history: [] } as any)
  })

  afterEach(() => {
    cleanup()
  })

  it('locks Fat ON/Compulsory, toggles SNF & Degree independently, and omits global Used-for-Rate overrides in DairyProfile', async () => {
    vi.spyOn(api.measurementConfig, 'get').mockResolvedValue({
      success: true,
      data: {
        activeConfig: {
          versionNumber: 3,
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: true,
          snfRequired: false,
          snfUsedForRate: false,
          degreeEnabled: true,
          degreeRequired: false,
          degreeUsedForRate: false,
          morningShiftStartHour: 5,
          morningShiftEndHour: 12,
          eveningShiftStartHour: 16,
          eveningShiftEndHour: 23,
        },
        history: [],
      },
    } as any)

    renderWithQuery(<DairyProfilePage />)
    fireEvent.click(screen.getByRole('button', { name: /Measurement/i }))

    await waitFor(() => {
      expect(screen.getByText(/Fat % \(Permanently Locked ON\)/i)).toBeTruthy()
      expect(screen.getByText(/Fat \(Compulsory\) • SNF \(Opt\) • CLR \(Opt\)/i)).toBeTruthy()
    })

    const enabledLockedCheckbox = screen.getByLabelText(/Enabled \(Locked ON\)/i) as HTMLInputElement
    const compulsoryCheckbox = screen.getByLabelText(/Compulsory Capture/i) as HTMLInputElement
    expect(enabledLockedCheckbox.checked).toBe(true)
    expect(enabledLockedCheckbox.disabled).toBe(true)
    expect(compulsoryCheckbox.checked).toBe(true)
    expect(compulsoryCheckbox.disabled).toBe(true)

    expect(screen.queryByText(/Used for Rate/i)).toBeNull()
    expect(screen.getByText(/independently governed by each milk category's active approved rate chart/i)).toBeTruthy()

    const captureCheckboxes = screen.getAllByLabelText(/Capture Enabled/i) as HTMLInputElement[]
    expect(captureCheckboxes).toHaveLength(2) // SNF & Degree
    expect(captureCheckboxes[0].checked).toBe(true)
    expect(captureCheckboxes[1].checked).toBe(true)

    fireEvent.click(captureCheckboxes[1]) // Toggle Degree OFF independently while SNF remains ON
    expect(captureCheckboxes[0].checked).toBe(true)
    expect(captureCheckboxes[1].checked).toBe(false)
  })

  it('allows COW (FAT_SNF_DEGREE) & BUFFALO (FAT_SNF) simultaneously without mismatch warning, and flags only COW when Degree is OFF', async () => {
    vi.spyOn(api.rateCharts, 'getAllWithMeta').mockResolvedValue({
      charts: [
        {
          id: 'ver-cow-3ax',
          chartId: 'chart-cow-3ax',
          versionId: 'ver-cow-3ax',
          title: 'Cow 3-Axis Matrix',
          milkCategory: 'COW',
          pricingType: 'GRID',
          axesMode: 'FAT_SNF_DEGREE',
          centerId: null,
          status: 'ACTIVE',
          lifecycleStatus: 'ACTIVE',
          version: 1,
          effectiveDate: '2026-12-01',
          cellCount: 6,
        } as any,
        {
          id: 'ver-buf-2ax',
          chartId: 'chart-buf-2ax',
          versionId: 'ver-buf-2ax',
          title: 'Buffalo 2-Axis Matrix',
          milkCategory: 'BUFFALO',
          pricingType: 'GRID',
          axesMode: 'FAT_SNF',
          centerId: null,
          status: 'ACTIVE',
          lifecycleStatus: 'ACTIVE',
          version: 1,
          effectiveDate: '2026-12-01',
          cellCount: 10,
        } as any,
      ],
      meta: { canSelfApprove: true, otherCheckersCount: 0 },
    })

    // First: SNF ON + Degree ON -> zero conflict banners
    vi.spyOn(api.measurementConfig, 'get').mockResolvedValue({
      success: true,
      data: {
        activeConfig: {
          versionNumber: 1,
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: true,
          snfRequired: false,
          snfUsedForRate: false,
          degreeEnabled: true,
          degreeRequired: false,
          degreeUsedForRate: false,
        },
        history: [],
      },
    } as any)

    const view1 = renderWithQuery(<RateChartManagement />)
    await waitFor(() => {
      expect(screen.getAllByText(/Cow 3-Axis Matrix/i).length).toBeGreaterThan(0)
      expect(screen.getAllByText(/Buffalo 2-Axis Matrix/i).length).toBeGreaterThan(0)
    })
    expect(screen.queryByText(/Rate Chart Requires Disabled Capture Field/i)).toBeNull()
    view1.unmount()

    // Second: Degree OFF -> only COW FAT_SNF_DEGREE conflicts, BUFFALO FAT_SNF remains clean
    vi.spyOn(api.measurementConfig, 'get').mockResolvedValue({
      success: true,
      data: {
        activeConfig: {
          versionNumber: 2,
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: true,
          snfRequired: true,
          snfUsedForRate: true,
          degreeEnabled: false,
          degreeRequired: false,
          degreeUsedForRate: false,
        },
        history: [],
      },
    } as any)

    renderWithQuery(<RateChartManagement />)
    await waitFor(() => {
      expect(screen.getByText(/Rate Chart Requires Disabled Capture Field/i)).toBeTruthy()
    })
    expect(screen.getAllByText(/Cow 3-Axis Matrix/i).length).toBeGreaterThan(0)
    expect(screen.queryByText(/Active BUFFALO rate chart.*requires/i)).toBeNull()
  })
})
