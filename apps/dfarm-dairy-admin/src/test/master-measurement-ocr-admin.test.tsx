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
    serverBusinessDate: '2026-12-14',
    hasPermission: () => true,
    refreshSession: vi.fn(),
    setLiveAmcEntitlement: vi.fn(),
    amcEntitlement: null,
  }),
  formatDateInTz: () => '2026-12-14',
}))

import { DairyProfilePage } from '@/pages/profile/DairyProfile'
import { RateChartManagement } from '@/pages/rate-charts/RateChartManagement'
import { api } from '@/api'

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Master Dairy Admin Regression: Center-Scoped Measurement Settings & OCR Error Retry / Manual Fallback', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('DairyProfile supports center-scoped measurement config & saves evening shift hours cleanly', async () => {
    vi.spyOn(api.centers, 'getAll').mockResolvedValue([
      { id: 'center-a', name: 'Vita Center' } as any,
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

    const mcGetSpy = vi.spyOn(api.measurementConfig, 'get').mockResolvedValue({
      success: true,
      data: {
        activeConfig: {
          versionNumber: 3,
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: true,
          snfRequired: true,
          snfUsedForRate: true,
          degreeEnabled: false,
          degreeRequired: false,
          degreeUsedForRate: false,
          pricingAxesMode: 'FAT_SNF',
          morningShiftStartHour: 5,
          morningShiftEndHour: 12,
          eveningShiftStartHour: 16,
          eveningShiftEndHour: 23,
        },
        history: [],
      },
    } as any)
    const mcUpdateSpy = vi.spyOn(api.measurementConfig, 'update').mockResolvedValue({
      success: true,
      data: { versionNumber: 4, pricingAxesMode: 'FAT_SNF' },
    } as any)

    renderWithProviders(<DairyProfilePage />)
    fireEvent.click(screen.getByRole('button', { name: /Measurement/i }))

    await waitFor(() => {
      expect(screen.getByText(/Fat \(Compulsory\) • SNF \(Req\) • CLR Off/i)).toBeTruthy()
      expect(screen.getByLabelText(/Configuration Scope/i)).toBeTruthy()
    })

    fireEvent.change(screen.getByLabelText(/Configuration Scope/i), {
      target: { value: 'center-a' },
    })
    await waitFor(() => {
      expect(mcGetSpy).toHaveBeenCalledWith(mockUser.dairyId, 'center-a')
    })

    fireEvent.click(screen.getByRole('button', { name: /Save Versioned Configuration/i }))
    await waitFor(() => {
      expect(mcUpdateSpy).toHaveBeenCalledWith(
        mockUser.dairyId,
        expect.objectContaining({
          centerId: 'center-a',
          eveningShiftStartHour: 16,
          eveningShiftEndHour: 23,
        })
      )
    })
  })

  it('RateChartManagement uses selected center config for OCR upload and shows Retry + Manual Fallback on VISION_OCR_INVALID_JSON', async () => {
    vi.spyOn(api.centers, 'getAll').mockResolvedValue([
      { id: 'center-a', name: 'Vita Main' } as any,
    ])
    vi.spyOn(api.rateCharts, 'getAllWithMeta').mockResolvedValue({
      charts: [],
      meta: { canSelfApprove: true, otherCheckersCount: 0 },
    } as any)

    const mcGetSpy = vi.spyOn(api.measurementConfig, 'get').mockImplementation(async (_dairyId, centerId) => ({
      success: true,
      data: {
        activeConfig: {
          versionNumber: centerId === 'center-a' ? 2 : 1,
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: centerId === 'center-a',
          snfRequired: centerId === 'center-a',
          snfUsedForRate: centerId === 'center-a',
          degreeEnabled: false,
          degreeRequired: false,
          degreeUsedForRate: false,
          pricingAxesMode: centerId === 'center-a' ? 'FAT_SNF' : 'FAT_ONLY',
        },
        history: [],
      },
    }))

    let attempt = 0
    const extractSpy = vi.spyOn(api.rateCharts, 'extractOcr').mockImplementation(async () => {
      attempt += 1
      if (attempt === 1) {
        const err: any = new Error('Vision OCR response was not valid JSON conforming to the structured extraction schema.')
        err.code = 'VISION_OCR_INVALID_JSON'
        err.details = { finishReason: 'stop', retryUsed: true }
        throw err
      }
      return {
        success: true,
        data: {
          provider: 'OPENAI_COMPATIBLE',
          modelId: 'qwen/qwen3.7-flash',
          milkCategory: 'BUFFALO',
          axesMode: 'FAT_SNF',
          warnings: [],
          cells: [
            { id: 'c1', fatPercentage: 6.0, snfPercentage: 8.5, degreePercentage: null, ratePerUnit: 49.3, confidence: 0.99, status: 'VALID', reasons: [] },
            { id: 'c2', fatPercentage: 7.0, snfPercentage: 9.0, degreePercentage: null, ratePerUnit: 60.5, confidence: 0.99, status: 'VALID', reasons: [] },
          ],
          summary: { totalExtracted: 2, validCount: 2, uncertainCount: 0, missingCount: 0, invalidCount: 0 },
        },
      } as any
    })

    const { container } = renderWithProviders(<RateChartManagement />)
    fireEvent.click(screen.getByRole('button', { name: /C\. Vision OCR Import/i }))

    await waitFor(() => {
      expect(screen.getByText(/Capture Config for Target Scope:/i)).toBeTruthy()
    })

    // Select Buffalo, explicit FAT_SNF Chart Pricing Axes & Center A
    const selects = container.querySelectorAll('select')
    fireEvent.change(selects[0], { target: { value: 'BUFFALO' } })
    fireEvent.change(selects[1], { target: { value: 'FAT_SNF' } })
    fireEvent.change(selects[2], { target: { value: 'center-a' } })

    await waitFor(() => {
      expect(mcGetSpy).toHaveBeenCalledWith(mockUser.dairyId, 'center-a')
    })

    // Trigger file upload -> fails with VISION_OCR_INVALID_JSON -> keeps filename, shows Retry & Manual Fallback
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    const testFile = new File(['fake'], 'viraj-buffalo-chart.png', { type: 'image/png' })
    fireEvent.change(fileInput, { target: { files: [testFile] } })

    await waitFor(() => {
      expect(screen.getByText('VISION_OCR_INVALID_JSON')).toBeTruthy()
      expect(screen.getAllByText(/viraj-buffalo-chart\.png/).length).toBeGreaterThan(0)
      expect(screen.getByRole('button', { name: /Retry OCR Extraction/i })).toBeTruthy()
      expect(screen.getByRole('button', { name: /Enter Matrix Manually Instead/i })).toBeTruthy()
    })
    expect(extractSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        milkCategory: 'BUFFALO',
        targetAxesMode: 'FAT_SNF',
        centerId: 'center-a',
        fileName: 'viraj-buffalo-chart.png',
      })
    )

    // Retry succeeds cleanly and preserves BUFFALO extracted rows
    fireEvent.click(screen.getByRole('button', { name: /Retry OCR Extraction/i }))
    await waitFor(() => {
      expect(screen.getByDisplayValue('60.5')).toBeTruthy()
    })
  })
})
