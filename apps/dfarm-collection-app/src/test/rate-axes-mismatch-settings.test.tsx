// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { ratesApi } from '@/api/client'

const refreshRateChartsMock = vi.fn().mockResolvedValue(undefined)

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    operator: {
      id: 'admin-1',
      fullName: 'Admin User',
      role: 'PRIMARY_DAIRY_ADMIN',
      dairyId: 'dairy-1',
      dairyName: 'Shree Dairy',
      centerId: 'center-a',
      permissions: ['PUBLISH_RATE_CHART', 'CREATE_RATE_CHART', 'rate_charts:manage'],
    },
    logout: vi.fn(),
  }),
}))

vi.mock('@/context/HardwareContext', () => ({
  useHardware: () => ({
    rateCharts: {
      COW: {
        id: 'cow-org',
        chartId: 'chart-cow',
        versionId: 'ver-cow',
        version: 1,
        versionNumber: 1,
        milkCategory: 'COW',
        pricingType: 'GRID',
        axesMode: 'FAT_SNF',
        baseRate: 36,
        baseFat: 3.5,
        baseSnf: 8.5,
        fatFactor: 4.2,
        snfFactor: 1.8,
      },
    },
    dairySalesRates: {},
    snfFormula: null,
    measurementConfig: {
      organizationId: 'dairy-1',
      centerId: null,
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
    directorySyncMeta: null,
    rateSyncStatus: { synced: true, lastError: null },
    dairyRateChartsStatus: [],
    rateGovernanceMeta: { canSelfApprove: true, otherCheckersCount: 0 },
    amcEntitlement: null,
    serverTimeContext: { businessDate: '2026-12-18' },
    storageQuota: null,
    offlineQueueCount: 0,
    refreshRateCharts: refreshRateChartsMock,
    refreshCustomersAndTemplates: vi.fn().mockResolvedValue(undefined),
  }),
}))

vi.mock('@/components/diagnostics/PwaDiagnosticsCard', () => ({
  PwaDiagnosticsCard: () => null,
}))

vi.mock('@/pages/settings/ConfigurationPanel', () => ({
  ConfigurationPanel: () => null,
}))

import { SettingsView } from '@/pages/settings/SettingsView'

describe('SettingsView FAT_ONLY Rate Axes Mismatch & Quick Configure', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    refreshRateChartsMock.mockClear()
  })

  afterEach(() => {
    cleanup()
  })

  it('flags mismatched FAT_SNF chart on a FAT_ONLY dairy and publishes FAT_ONLY org-wide chart without SNF fields', async () => {
    const publishSpy = vi.spyOn(ratesApi, 'configureAndPublishChart').mockResolvedValue({ success: true } as any)

    render(<SettingsView />)

    expect(screen.getByText(/^CONFLICT$/i)).toBeTruthy()
    expect(screen.getByText(/Active COW rate chart uses 'FAT_SNF' axes, which requires a disabled capture field \(RATE_CHART_REQUIRES_DISABLED_MEASUREMENT/i)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Configure & Publish Rate Chart Here/i }))

    expect(screen.getByText(/Publish Active Rate Chart \(FAT_ONLY • Org-Wide\)/i)).toBeTruthy()
    expect(screen.queryByLabelText(/Base SNF %/i)).toBeNull()
    expect(screen.queryByLabelText(/SNF Factor/i)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Publish & Sync Rate Chart/i }))

    await waitFor(() => {
      expect(publishSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          milkCategory: 'COW',
          axesMode: 'FAT_ONLY',
          centerId: null,
          baseSnf: null,
          minSnf: null,
          maxSnf: null,
          snfFactor: 0,
        })
      )
      expect(refreshRateChartsMock).toHaveBeenCalledTimes(1)
    })
  })
})
