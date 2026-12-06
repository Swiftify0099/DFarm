// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts')
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div style={{ width: 800, height: 300 }}>{children}</div>
    ),
  }
})

import { api } from '@/api'
import { clearStoredAuth, setStoredAuth } from '@/api/client'
import { QualityAnalytics } from '@/pages/quality/QualityAnalytics'

function renderQualityAnalytics() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <QualityAnalytics />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

describe('QualityAnalytics & api.quality.getReadings', () => {
  beforeEach(() => {
    localStorage.clear()
    clearStoredAuth()
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('normalizes backend /collections/quality/readings payloads and renders without toFixed errors', async () => {
    setStoredAuth('tok-1', 'dairy-1', {
      id: 'admin-1',
      mobileNumber: '+919999999999',
      fullName: 'Ramesh Patel',
      dairyId: 'dairy-1',
      dairyName: 'Shree Ganesh Dairy',
      dairyCode: 'SGD-01',
      isPrimaryAdmin: true,
      role: 'PRIMARY_DAIRY_ADMIN',
      permissions: ['collections:view_all'],
      lastLoginAt: new Date().toISOString(),
      sessionToken: 'tok-1',
    })

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          count: 2,
          data: [
            {
              id: 'mc-1',
              timestamp: '2026-12-06T06:30:00.000Z',
              customerId: 'FRM-101',
              customerName: 'Suresh Kumar',
              shift: 'MORNING',
              milkCategory: 'COW',
              fatPercentage: 4.5,
              snfPercentage: 8.6,
              clrDensity: 28.4,
              weightLiters: 12.5,
              validationStatus: 'VALID',
              readingSource: 'HARDWARE_INTERFACE',
            },
            {
              id: 'mc-2',
              timestamp: '2026-12-06T07:15:00.000Z',
              customerId: null,
              customerName: null,
              shift: 'EVENING',
              milkCategory: 'BUFFALO',
              fatPercentage: 7.2,
              snfPercentage: null,
              clrDensity: null,
              weightLiters: 8.0,
              validationStatus: 'VALID',
              readingSource: 'HARDWARE_INTERFACE',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )

    renderQualityAnalytics()

    await waitFor(() => {
      expect(screen.getByText('Suresh Kumar')).toBeTruthy()
    })

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(screen.getByText('FRM-101')).toBeTruthy()
    expect(screen.getByText('COW')).toBeTruthy()
    expect(screen.getByText('4.5%')).toBeTruthy()
    expect(screen.getByText('8.6%')).toBeTruthy()
    expect(screen.getByText('28.4')).toBeTruthy()

    expect(screen.getByText('Unknown Farmer')).toBeTruthy()
    expect(screen.getByText('BUFFALO')).toBeTruthy()
    expect(screen.getByText('7.2%')).toBeTruthy()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2)
  })

  it('handles undefined numeric reading fields safely in ClayTable renderers', async () => {
    vi.spyOn(api.quality, 'getReadings').mockResolvedValue([
      {
        id: 'mc-3',
        dairyId: 'dairy-1',
        timestamp: '2026-12-06T08:00:00.000Z',
        date: '2026-12-06',
        shift: 'MORNING',
        customerCode: 'FRM-202',
        customerName: 'Mahesh Yadav',
        category: 'COW',
        fat: undefined as unknown as number | null,
        snf: undefined as unknown as number | null,
        clrDensity: undefined as unknown as number | null,
        adulterationStatus: 'CLEAN',
        readingValid: true,
        sensorTelemetry: {
          opticalLactometerOk: true,
          weightCellStable: true,
        },
      },
    ])

    renderQualityAnalytics()

    await waitFor(() => {
      expect(screen.getByText('Mahesh Yadav')).toBeTruthy()
    })

    expect(screen.getByText('FRM-202')).toBeTruthy()
    expect(screen.getAllByText('—').length).toBe(3)
  })
})
