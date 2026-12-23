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
  permissions: ['rate_charts:manage', 'CREATE_RATE_CHART', 'VIEW_RATE_CHARTS'],
  lastLoginAt: new Date().toISOString(),
  sessionToken: 'tok-1',
}

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isAuthenticated: true,
    timezone: 'Asia/Kolkata',
    serverBusinessDate: '2026-12-24',
    hasPermission: () => true,
  }),
  formatDateInTz: () => '2026-12-24',
}))

import { RateChartManagement } from '@/pages/rate-charts/RateChartManagement'
import { api } from '@/api'
import { ApiError, clearStoredAuth, setStoredAuth } from '@/api/client'
import { prepareOcrFilePayload } from '@/utils/ocrImage'

function renderRateChartPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RateChartManagement />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Dairy Admin Image OCR Fetch Resilience & Payload Optimization', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    clearStoredAuth()
    vi.spyOn(api.centers, 'getAll').mockResolvedValue([])
    vi.spyOn(api.rateCharts, 'getAllWithMeta').mockResolvedValue({
      charts: [],
      meta: { canSelfApprove: true, otherCheckersCount: 0 },
    })
    vi.spyOn(api.measurementConfig, 'get').mockResolvedValue({
      success: true,
      data: {
        activeConfig: {
          id: 'mc-1',
          organizationId: mockUser.dairyId,
          centerId: null,
          versionNumber: 1,
          isActive: true,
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
        },
        history: [],
      },
    } as any)
  })

  afterEach(() => {
    cleanup()
    clearStoredAuth()
  })

  it('converts raw TypeError("Failed to fetch") in api.rateCharts.extractOcr into informative ApiError NETWORK_ERROR', async () => {
    setStoredAuth('tok-1', mockUser.dairyId, mockUser)
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))

    await expect(
      api.rateCharts.extractOcr({
        fileBase64: 'data:image/png;base64,ZmFrZQ==',
        mimeType: 'image/png',
        fileName: 'chart.png',
      })
    ).rejects.toMatchObject({
      name: 'ApiError',
      code: 'NETWORK_ERROR',
      status: 503,
      message: expect.stringMatching(/Unable to reach the backend API.*Failed to fetch/i),
    })
  })

  it('shows actionable network recovery UI and Retry/Manual fallback when OCR request throws TypeError("Failed to fetch")', async () => {
    vi.spyOn(api.rateCharts, 'extractOcr').mockRejectedValue(new TypeError('Failed to fetch'))

    const { container } = renderRateChartPage()
    fireEvent.click(await screen.findByRole('button', { name: /C\. Vision OCR Import/i }))

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(['fake-png'], 'rate-photo.png', { type: 'image/png' })
    fireEvent.change(fileInput, { target: { files: [file] } })

    await waitFor(() => {
      expect(screen.getByText('OCR_NETWORK_ERROR')).toBeTruthy()
      expect(screen.getAllByText(/Could not complete Vision OCR request/i).length).toBeGreaterThanOrEqual(2)
      expect(screen.getByRole('button', { name: /Retry OCR Extraction/i })).toBeTruthy()
      expect(screen.getByRole('button', { name: /Enter Matrix Manually Instead/i })).toBeTruthy()
    })
  })

  it('blocks oversized PDFs (>7 MB) client-side before upload with DOCUMENT_TOO_LARGE', async () => {
    const oversizedPdf = new File([new Uint8Array(7 * 1024 * 1024 + 1024)], 'huge-chart.pdf', {
      type: 'application/pdf',
    })

    await expect(prepareOcrFilePayload(oversizedPdf)).rejects.toMatchObject({
      name: 'ApiError',
      code: 'DOCUMENT_TOO_LARGE',
      status: 413,
    })
  })

  it('keeps small image files untouched and rejects unsupported file types', async () => {
    const smallImg = new File(['fake-jpeg-bytes'], 'small-chart.jpg', { type: 'image/jpeg' })
    const prepared = await prepareOcrFilePayload(smallImg)
    expect(prepared.mimeType).toBe('image/jpeg')
    expect(prepared.fileName).toBe('small-chart.jpg')
    expect(prepared.optimized).toBe(false)
    expect(prepared.fileBase64).toContain('data:image/jpeg;base64,')

    const textFile = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    await expect(prepareOcrFilePayload(textFile)).rejects.toMatchObject({
      name: 'ApiError',
      code: 'UNSUPPORTED_DOCUMENT_TYPE',
      status: 400,
    })
  })
})
