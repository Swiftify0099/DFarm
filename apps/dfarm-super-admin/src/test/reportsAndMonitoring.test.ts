import { describe, it, expect, beforeEach, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { storage } from '@/services/storage'
import {
  TEST_PLATFORM_HEALTH,
  TEST_REPORT_DAIRY_GROWTH,
  TEST_SUPER_ADMIN_USER,
  mockJsonResponse,
} from './fixtures/superAdminFixtures'

describe('Platform Monitoring & Tenant-Isolated Reports (Real apiClient)', () => {
  beforeEach(() => {
    storage.clear()
    vi.restoreAllMocks()
  })

  it('fetches live platform health metrics across multi-tenant nodes from backend', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse({ success: true, data: TEST_PLATFORM_HEALTH })
    )

    const health = await apiClient.getPlatformHealth()
    expect(health.overallStatus).toBe('operational')
    expect(health.components.length).toBeGreaterThan(0)
    expect(health.syncMetrics.activeDairyNodesOnline).toBe(2)
    expect(health.deviceMetrics.totalRegisteredHardwareUnits).toBe(10)
  })

  it('generates dairy growth report without exposing customer-level ledger fields', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse({ success: true, data: TEST_REPORT_DAIRY_GROWTH })
    )

    const report = await apiClient.generateReport(
      {
        reportType: 'dairy_growth',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
      },
      TEST_SUPER_ADMIN_USER
    )

    expect(report.title).toContain('Dairy Registration')
    expect(report.rows.length).toBeGreaterThan(0)
    expect(report.summaryMetrics['Total Registered Tenants']).toBeDefined()
    report.rows.forEach((row) => {
      expect(row.dairyCode).toBeDefined()
      expect(row).not.toHaveProperty('farmerId')
      expect(row).not.toHaveProperty('milkFat')
      expect(row).not.toHaveProperty('farmerPaymentAmount')
    })
  })

  it('generates dairy_lifecycle, admin_compliance, and sync_health reports without exposing customer PII', async () => {
    const lifecycleReport = {
      reportType: 'dairy_lifecycle' as const,
      title: 'Dairy Tenant Lifecycle Compliance Report',
      generatedAt: '2026-11-28T06:00:00.000Z',
      generatedBy: TEST_SUPER_ADMIN_USER.fullName,
      totalRecords: 2,
      summaryMetrics: { 'Total Tenants': 2, 'Suspended Tenants': 1 },
      rows: [
        {
          id: 'lc-1',
          date: '2026-06-01',
          dairyCode: 'DF-BLR-0042',
          dairyName: 'Amrith Milk Producer Co-op',
          metricOrEvent: 'Active Tenant Compliance Verified',
          stateOrRegion: 'Karnataka',
          status: 'active',
          value: 1,
        },
      ],
    }

    const adminComplianceReport = {
      reportType: 'admin_compliance' as const,
      title: 'Primary Admin Provisioning & Verification Compliance',
      generatedAt: '2026-11-28T06:00:00.000Z',
      generatedBy: TEST_SUPER_ADMIN_USER.fullName,
      totalRecords: 2,
      summaryMetrics: { 'Total Primary Admins': 2, 'Verified Admins': 2 },
      rows: [
        {
          id: 'ac-1',
          date: '2026-06-01',
          dairyCode: 'DF-BLR-0042',
          dairyName: 'Amrith Milk Producer Co-op',
          metricOrEvent: 'Primary Admin Verified',
          stateOrRegion: 'Karnataka',
          status: 'active',
          value: 1,
        },
      ],
    }

    const syncHealthReport = {
      reportType: 'sync_health' as const,
      title: 'Edge Hardware Sync & Node Health Report',
      generatedAt: '2026-11-28T06:00:00.000Z',
      generatedBy: TEST_SUPER_ADMIN_USER.fullName,
      totalRecords: 2,
      summaryMetrics: { 'Healthy Nodes': 2, 'Degraded Nodes': 0 },
      rows: [
        {
          id: 'sh-1',
          date: '2026-11-28',
          dairyCode: 'DF-BMT-0001',
          dairyName: 'Baramati Milk Union',
          metricOrEvent: 'Sync Healthy (85ms avg)',
          stateOrRegion: 'Maharashtra',
          status: 'healthy',
          value: 85,
        },
      ],
    }

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: lifecycleReport }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: adminComplianceReport }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: syncHealthReport }))

    const lc = await apiClient.generateReport(
      { reportType: 'dairy_lifecycle', startDate: '2026-01-01', endDate: '2026-12-31' },
      TEST_SUPER_ADMIN_USER
    )
    expect(lc.title).toContain('Lifecycle')
    expect(lc.rows.length).toBeGreaterThan(0)
    expect(lc.summaryMetrics['Suspended Tenants']).toBeDefined()

    const ac = await apiClient.generateReport(
      { reportType: 'admin_compliance', startDate: '2026-01-01', endDate: '2026-12-31' },
      TEST_SUPER_ADMIN_USER
    )
    expect(ac.title).toContain('Admin Provisioning')
    expect(ac.rows.length).toBeGreaterThan(0)
    expect(ac.summaryMetrics['Total Primary Admins']).toBeDefined()

    const sh = await apiClient.generateReport(
      { reportType: 'sync_health', startDate: '2026-01-01', endDate: '2026-12-31' },
      TEST_SUPER_ADMIN_USER
    )
    expect(sh.title).toContain('Hardware Sync')
    expect(sh.rows.length).toBeGreaterThan(0)

    for (const report of [lc, ac, sh]) {
      report.rows.forEach((row) => {
        expect(row.dairyCode).toBeDefined()
        expect(row).not.toHaveProperty('farmerId')
        expect(row).not.toHaveProperty('milkFat')
        expect(row).not.toHaveProperty('farmerPaymentAmount')
      })
    }

    expect(fetchSpy).toHaveBeenCalledTimes(3)
    expect(fetchSpy).toHaveBeenLastCalledWith(
      expect.stringMatching(/\/super-admin\/reports\/generate$/),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ reportType: 'sync_health', startDate: '2026-01-01', endDate: '2026-12-31' }),
      })
    )
  })

  it('fails closed when health or reporting endpoints fail instead of returning synthetic data', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ success: false, error: 'Telemetry store offline' }, 503))
      .mockResolvedValueOnce(mockJsonResponse({ success: false, error: 'Telemetry store offline' }, 503))

    await expect(apiClient.getPlatformHealth()).rejects.toThrow(/Telemetry store offline/i)
    await expect(
      apiClient.generateReport(
        { reportType: 'sync_health', startDate: '2026-01-01', endDate: '2026-12-31' },
        TEST_SUPER_ADMIN_USER
      )
    ).rejects.toThrow(/Telemetry store offline/i)
  })
})
