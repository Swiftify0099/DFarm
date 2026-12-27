// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

const mockUser = {
  id: 'admin-1',
  mobileNumber: '+919999999999',
  fullName: 'Ramesh Patel',
  dairyId: 'dairy-uuid-1111',
  dairyName: 'Shree Ganesh Dairy',
  dairyCode: 'SGD-01',
  isPrimaryAdmin: true,
  role: 'PRIMARY_DAIRY_ADMIN' as const,
  permissions: [
    'rate_charts:manage',
    'CREATE_RATE_CHART',
    'PUBLISH_RATE_CHART',
    'VIEW_RATE_CHARTS',
  ],
  lastLoginAt: new Date().toISOString(),
  sessionToken: 'tok-1',
}

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isAuthenticated: true,
    timezone: 'Asia/Kolkata',
    serverBusinessDate: '2026-12-18',
    hasPermission: () => true,
    refreshSession: vi.fn(),
    setLiveAmcEntitlement: vi.fn(),
    amcEntitlement: null,
  }),
  formatDateInTz: () => '2026-12-18',
}))

import { DairyProfilePage } from '@/pages/profile/DairyProfile'
import { RateChartManagement } from '@/pages/rate-charts/RateChartManagement'
import { api } from '@/api'

describe('Rate Chart Axes Mismatch Remediation & Query Cache Isolation', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('isolates DairyProfile and RateChartManagement query caches, surfaces mismatch banner, and supports 1-click Auto Builder fix & center override deactivation', async () => {
    const sharedClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    vi.spyOn(api.centers, 'getAll').mockResolvedValue([
      { id: 'center-a', name: 'Vita Center', code: 'VC-01' } as any,
    ])
    vi.spyOn(api.dairyConfig, 'getProfile').mockResolvedValue({
      id: mockUser.dairyId,
      name: mockUser.dairyName,
      timezone: 'Asia/Kolkata',
      contact: { businessPhone: '+919999999999', businessEmail: '' },
    } as any)
    vi.spyOn(api.dairyConfig, 'getEntitlement').mockResolvedValue(null as any)
    vi.spyOn(api.snfFormula, 'get').mockResolvedValue({ active: {}, history: [] } as any)
    vi.spyOn(api.sales, 'getRates').mockResolvedValue({ active: [], history: [] } as any)

    // Envelope response shape matching real backend
    vi.spyOn(api.measurementConfig, 'get').mockResolvedValue({
      success: true,
      data: {
        activeConfig: {
          versionNumber: 2,
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: false,
          snfRequired: false,
          snfUsedForRate: false,
          degreeEnabled: false,
          degreeRequired: false,
          degreeUsedForRate: false,
          pricingAxesMode: 'FAT_ONLY',
          morningShiftStartHour: 5,
          morningShiftEndHour: 12,
          eveningShiftStartHour: 16,
          eveningShiftEndHour: 23,
        },
        history: [],
      },
    } as any)

    vi.spyOn(api.measurementConfig, 'update').mockResolvedValue({
      success: true,
      data: { versionNumber: 3, fatEnabled: true, snfEnabled: false, degreeEnabled: false },
      conflictingCharts: [
        {
          code: 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT',
          chartId: 'chart-cow-1',
          versionId: 'ver-cow-1',
          name: 'Legacy Cow Matrix',
          milkCategory: 'COW',
          centerId: 'center-a',
          chartAxesMode: 'FAT_SNF',
          details: { disabledField: 'SNF', requiredAxes: 'FAT_SNF' },
        },
      ],
      warnings: ["Active COW rate chart \"Legacy Cow Matrix\" uses 'FAT_SNF' axes, which requires SNF capture (currently disabled)."],
    } as any)

    vi.spyOn(api.rateCharts, 'getAllWithMeta').mockResolvedValue({
      charts: [
        {
          id: 'ver-cow-1',
          chartId: 'chart-cow-1',
          versionId: 'ver-cow-1',
          title: 'Legacy Cow Matrix',
          milkCategory: 'COW',
          pricingType: 'GRID',
          axesMode: 'FAT_SNF',
          centerId: 'center-a',
          centerScope: 'CENTER_SPECIFIC',
          status: 'ACTIVE',
          lifecycleStatus: 'ACTIVE',
          version: 1,
          effectiveDate: '2026-12-01',
          cellCount: 4,
        } as any,
      ],
      meta: { canSelfApprove: true, otherCheckersCount: 0 },
    })

    const deactivateSpy = vi.spyOn(api.rateCharts, 'deactivateChart').mockResolvedValue({ success: true } as any)

    // 1. Mount DairyProfile first -> populates envelope-shaped cache
    const profileView = render(
      <QueryClientProvider client={sharedClient}>
        <MemoryRouter>
          <DairyProfilePage />
        </MemoryRouter>
      </QueryClientProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: /Measurement/i }))
    await waitFor(() => {
      expect(screen.getByText(/Fat \(Compulsory\) • SNF Off • CLR Off/i)).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: /Save Versioned Configuration/i }))
    await waitFor(() => {
      expect(screen.getByText(/Fix in Rate Charts/i)).toBeTruthy()
      expect(screen.getByText(/Legacy Cow Matrix/i)).toBeTruthy()
    })
    profileView.unmount()

    // 2. Mount RateChartManagement sharing the same QueryClient -> displays configuration conflict remediation banner
    render(
      <QueryClientProvider client={sharedClient}>
        <MemoryRouter>
          <RateChartManagement />
        </MemoryRouter>
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(screen.getByText(/Rate Chart Requires Disabled Capture Field/i)).toBeTruthy()
      expect(screen.getByText(/uses/i)).toBeTruthy()
      expect(screen.getByRole('button', { name: /Fix: Create Compatible FAT_ONLY Chart/i })).toBeTruthy()
    })

    // 3. Deactivate stale center override button triggers deactivate API
    const deactivateButtons = screen.getAllByRole('button', { name: /Deactivate Center Override/i })
    fireEvent.click(deactivateButtons[0])
    await waitFor(() => {
      expect(deactivateSpy).toHaveBeenCalledWith('chart-cow-1', expect.any(String))
    })

    // 4. Quick-fix CTA opens Auto Builder pre-configured to COW + FAT_ONLY
    fireEvent.click(screen.getByRole('button', { name: /Fix: Create Compatible FAT_ONLY Chart/i }))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /D\. Automatic Rate Chart Builder/i })).toBeTruthy()
      const modeSelect = screen.getByLabelText(/Rate Axes Mode/i) as HTMLSelectElement
      expect(modeSelect.value).toBe('FAT_ONLY')
    })
  })

  it('closes publish modal on RATE_CHART_REQUIRES_DISABLED_MEASUREMENT for BUFFALO FAT_SNF and lets admin enable SNF capture & retry publish', async () => {
    const sharedClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    vi.spyOn(api.centers, 'getAll').mockResolvedValue([])
    vi.spyOn(api.measurementConfig, 'get').mockResolvedValue({
      success: true,
      data: {
        activeConfig: {
          versionNumber: 2,
          fatEnabled: true,
          fatRequired: true,
          snfEnabled: false,
          snfRequired: false,
          degreeEnabled: false,
          degreeRequired: false,
        },
        history: [],
      },
    } as any)
    vi.spyOn(api.rateCharts, 'getAllWithMeta').mockResolvedValue({
      charts: [
        {
          id: 'ver-buf-1',
          chartId: 'chart-buf-1',
          versionId: 'ver-buf-1',
          title: 'Buffalo FAT_SNF Matrix',
          milkCategory: 'BUFFALO',
          pricingType: 'GRID',
          axesMode: 'FAT_SNF',
          centerId: null,
          centerScope: 'ORGANIZATION_WIDE',
          status: 'APPROVED',
          lifecycleStatus: 'APPROVED',
          version: 1,
          effectiveDate: '2026-12-27',
          cellCount: 10,
        } as any,
      ],
      meta: { canSelfApprove: true, otherCheckersCount: 0 },
    })

    const updateSpy = vi.spyOn(api.measurementConfig, 'update').mockResolvedValue({
      success: true,
      data: { versionNumber: 3, fatEnabled: true, snfEnabled: true, snfRequired: false, degreeEnabled: false },
    } as any)

    const activateErr = Object.assign(
      new Error("Cannot publish BUFFALO rate chart with 'FAT_SNF' axes: Rate chart 'FAT_SNF' requires SNF %, but SNF capture is disabled in global measurement configuration."),
      {
        code: 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT',
        status: 400,
        details: {
          milkCategory: 'BUFFALO',
          rateChartId: 'chart-buf-1',
          rateChartVersionId: 'ver-buf-1',
          rateChartVersion: 1,
          organizationId: mockUser.dairyId,
          centerId: null,
          scope: 'ORGANIZATION_WIDE',
          requiredAxes: 'FAT_SNF',
          disabledField: 'SNF',
        },
      }
    )
    const activateSpy = vi
      .spyOn(api.rateCharts, 'activateVersion')
      .mockRejectedValueOnce(activateErr)
      .mockResolvedValueOnce({ success: true } as any)

    render(
      <QueryClientProvider client={sharedClient}>
        <MemoryRouter>
          <RateChartManagement />
        </MemoryRouter>
      </QueryClientProvider>
    )

    const publishBtn = await screen.findByRole('button', { name: /^Publish$/i })
    fireEvent.click(publishBtn)

    const confirmBtn = await screen.findByRole('button', { name: /Publish Live/i })
    fireEvent.click(confirmBtn)

    // Modal closes and actionable remediation controls appear
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Publish Live/i })).toBeNull()
      expect(screen.getByRole('button', { name: /Enable SNF Capture & Publish/i })).toBeTruthy()
      const settingsLink = screen.getByRole('link', { name: /Open Measurement Settings/i })
      expect(settingsLink.getAttribute('href')).toBe('/profile?tab=MEASUREMENTS')
    })

    // 1-click remediation enables SNF capture (optional globally) and retries publish
    fireEvent.click(screen.getByRole('button', { name: /Enable SNF Capture & Publish/i }))
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(mockUser.dairyId, {
        centerId: null,
        snfEnabled: true,
        snfRequired: false,
      })
      expect(activateSpy).toHaveBeenCalledTimes(2)
      expect(screen.getByText(/Enabled SNF capture .* and published the BUFFALO rate chart/i)).toBeTruthy()
    })
  })
})
