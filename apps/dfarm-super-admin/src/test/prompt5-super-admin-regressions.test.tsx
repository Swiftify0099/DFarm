// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { apiClient } from '@/api/client'
import { MonitoringPage } from '@/features/monitoring/MonitoringPage'
import { AuditLogsPage } from '@/features/audit/AuditLogsPage'
import { ActivationPage } from '@/features/auth/ActivationPage'

function wrapWithProviders(node: React.ReactElement, initialEntry = '/') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>{node}</MemoryRouter>
    </QueryClientProvider>
  )
}

describe('Prompt 5 — Super Admin Frontend Security & Crash Regressions', () => {
  beforeEach(() => {
    sessionStorage.clear()
    localStorage.clear()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('SA-BUG-004: MonitoringPage renders null telemetry safely without crashing', async () => {
    vi.spyOn(apiClient, 'getPlatformHealth').mockResolvedValue({
      overallStatus: 'operational',
      systemVersion: '1.0.0',
      deploymentRegion: 'ap-south-1',
      lastHealthCheck: new Date().toISOString(),
      syncMetrics: {
        activeDairyNodesOnline: null as unknown as number,
        totalSyncedEventsToday: null as unknown as number,
        pendingQueueDepth: null as unknown as number,
        avgSyncLatencyMs: null as unknown as number,
        failedEvents24h: 0,
      },
      deviceMetrics: {
        onlineHardwareUnits: 0,
        offlineHardwareUnits: 0,
        totalRegisteredHardwareUnits: 0,
        bluetoothMilkAnalyzersConnected: 0,
        digitalScalesConnected: 0,
      },
      components: [
        {
          name: 'Central PostgreSQL',
          status: 'operational',
          details: 'Reachable',
          uptime24h: null as unknown as number,
          responseTimeMs: null as unknown as number,
          lastCheckedAt: new Date().toISOString(),
        },
      ],
      activeIncidents: [],
    })

    wrapWithProviders(<MonitoringPage />)
    await waitFor(() => {
      expect(screen.getByText('Platform Operational Telemetry')).toBeTruthy()
    })
    expect(screen.getByText('Not Collected')).toBeTruthy()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(4)
  })

  it('SA-BUG-010: AuditLogsPage handles normalized UPPER_SNAKE_CASE rows without crashing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          count: 1,
          data: [
            {
              id: 'aud-1',
              timestamp: '2026-12-30T10:00:00.000Z',
              action: 'DAIRY_CREATED',
              actorId: 'u-1',
              actorName: 'QA Admin',
              actorRole: 'SUPER_ADMIN',
              entityType: 'ORGANIZATION',
              entityId: 'org-1',
              details: { dairyName: 'DFARM QA Dairy' },
              ipAddress: '127.0.0.1',
              status: 'SUCCESS',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )

    wrapWithProviders(<AuditLogsPage />)
    await waitFor(() => {
      expect(screen.getByText('DAIRY CREATED')).toBeTruthy()
    })
    expect(screen.getByText('SUCCESS')).toBeTruthy()
    expect(screen.getByText('DFARM QA Dairy')).toBeTruthy()
  })

  it('SA-BUG-001 & SA-BUG-002: requestOtp uses dedicated super-admin route; missing permissions fail closed', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/auth/super-admin/otp/request')) {
        return new Response(JSON.stringify({ success: true, message: 'Sent' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(
        JSON.stringify({
          token: 'tok-test',
          user: { id: 'sa-1', fullName: 'QA SA' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    })

    await apiClient.requestOtp({ mobile: '9876543210' })
    expect(String(fetchMock.mock.calls[0][0])).toContain('/auth/super-admin/otp/request')
    const firstHeaders = (fetchMock.mock.calls[0][1]?.headers ?? {}) as Record<string, string>
    expect(firstHeaders['X-Client-App']).toBe('dfarm-super-admin')

    const session = await apiClient.verifyOtp({
      mobile: '9876543210',
      otp: '123456',
      requestId: 'r-1',
    })
    expect(session.user.permissions).toEqual([])
  })

  it('SA-BUG-007: logout surfaces warning when server revocation returns 503', async () => {
    sessionStorage.setItem(
      'dfarm_super_admin_session',
      JSON.stringify({
        token: 'tok-1',
        refreshToken: 'ref-1',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        user: { id: 'sa-1', permissions: [] },
      })
    )
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'REVOCATION_DB_UNAVAILABLE' }), { status: 503 })
    )
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await apiClient.logout()
    expect(result.serverRevoked).toBe(false)
    expect(result.warning).toContain('HTTP 503')
    expect(sessionStorage.getItem('dfarm_super_admin_session')).toBeNull()
    expect(warnSpy).toHaveBeenCalled()
  })

  it('SA-RT-001: ActivationPage short-circuits when token is absent even if dairyCode is supplied', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    wrapWithProviders(<ActivationPage />, '/activate?dairyCode=DF-QA-0000')
    await waitFor(() => {
      expect(screen.getByText(/No activation token found in URL/i)).toBeTruthy()
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
