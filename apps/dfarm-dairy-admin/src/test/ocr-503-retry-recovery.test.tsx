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
  dairyName: 'Shivshakti Milk',
  dairyCode: 'SSM-01',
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
    serverBusinessDate: '2026-12-27',
    hasPermission: () => true,
  }),
  formatDateInTz: () => '2026-12-27',
}))

import { RateChartManagement } from '@/pages/rate-charts/RateChartManagement'
import { api } from '@/api'
import { ApiError, classifyOcrError } from '@/api/client'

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

describe('Dairy Admin Vision OCR HTTP 503 Retry Ownership & Recovery UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(api.centers, 'getAll').mockResolvedValue([
      { id: 'center-shivshakti', name: "Shivshakti Milk's Main Center" } as any,
    ])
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
  })

  it('classifies backend HTTP 503 as retryable=true with autoRetryAllowed=false to avoid retry multiplication', () => {
    const err503 = new ApiError(
      'Vision OCR provider upstream service error (HTTP 503).',
      'VISION_OCR_PROVIDER_ERROR',
      502,
      {
        upstreamStatus: 503,
        providerHttpStatus: 503,
        failureLayer: 'PROVIDER_UPSTREAM_5XX',
        retryable: true,
        retryCount: 2,
        attemptNumber: 3,
        maxAttempts: 3,
      }
    )
    const classified = classifyOcrError(err503)
    expect(classified.code).toBe('VISION_OCR_PROVIDER_ERROR')
    expect(classified.retryable).toBe(true)
    expect(classified.autoRetryAllowed).toBe(false)
    expect(classified.failureLayer).toBe('PROVIDER_UPSTREAM_5XX')

    // Backend-retried network failure must NOT multiply into another frontend auto-retry loop
    const backendNetErr = new ApiError(
      'Vision OCR request failed: socket hang up',
      'VISION_OCR_REQUEST_FAILED',
      502,
      {
        failureLayer: 'PROVIDER_CONNECTION_RESET',
        retryable: true,
        retryCount: 2,
        attemptNumber: 3,
        maxAttempts: 3,
      }
    )
    expect(classifyOcrError(backendNetErr).autoRetryAllowed).toBe(false)

    // Client-side fetch drop still allows bounded client auto-retry
    expect(classifyOcrError(new TypeError('Failed to fetch')).autoRetryAllowed).toBe(true)
  })

  it('does not trigger duplicate frontend retries on exhausted backend 503, shows diagnostics, and preserves COW/center/file for manual Retry', async () => {
    const extractSpy = vi
      .spyOn(api.rateCharts, 'extractOcr')
      .mockRejectedValueOnce(
        new ApiError(
          'Vision OCR provider upstream service error (HTTP 503). Please try again shortly.',
          'VISION_OCR_PROVIDER_ERROR',
          502,
          {
            provider: 'GOOGLE_GEMINI',
            providerHost: 'generativelanguage.googleapis.com',
            modelId: 'gemini-helium',
            upstreamStatus: 503,
            providerHttpStatus: 503,
            failureLayer: 'PROVIDER_UPSTREAM_5XX',
            upstreamErrorCode: 'UNAVAILABLE',
            upstreamErrorMessage: 'The model is overloaded. Please try again later.',
            retryAfter: '2',
            retryCount: 2,
            attemptNumber: 3,
            maxAttempts: 3,
            retryable: true,
            jobId: '8261cdda-ee68-4778-bee7-af837eeafc17',
            requestId: '1ad06f3a-1ac3-4c7e-abdc-e0a09c25b324',
          },
          2
        )
      )

    const { container } = renderRateChartPage()
    fireEvent.click(await screen.findByRole('button', { name: /C\. Vision OCR Import/i }))

    const selects = container.querySelectorAll('select')
    // Select center explicitly; keep COW milk category
    fireEvent.change(selects[2], { target: { value: 'center-shivshakti' } })

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(['fake-cow-jpg'], 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg', {
      type: 'image/jpeg',
    })
    fireEvent.change(fileInput, { target: { files: [file] } })

    await waitFor(() => {
      expect(screen.getByText('VISION_OCR_PROVIDER_ERROR')).toBeTruthy()
      expect(screen.getByText(/Failure layer: PROVIDER_UPSTREAM_5XX/i)).toBeTruthy()
      expect(screen.getByText(/Attempts: 3\/3/i)).toBeTruthy()
      expect(screen.getByText(/Retries: 2/i)).toBeTruthy()
      expect(screen.getByText(/Retryable: YES/i)).toBeTruthy()
      expect(screen.getByText(/Provider: GOOGLE_GEMINI/i)).toBeTruthy()
      expect(screen.getByText(/Upstream code: UNAVAILABLE/i)).toBeTruthy()
      expect(screen.getByText(/Provider temporarily unavailable \(HTTP 503\)\. Attempts completed: 3\./i)).toBeTruthy()
    })

    // Crucial: frontend must NOT create additional jobs for the backend-retried 503
    expect(extractSpy).toHaveBeenCalledTimes(1)

    // Manual Retry preserves COW, center-shivshakti, and exact filename
    extractSpy.mockResolvedValueOnce({
      success: true,
      data: {
        provider: 'GOOGLE_GEMINI',
        modelId: 'gemini-helium',
        milkCategory: 'COW',
        axesMode: 'FAT_SNF',
        detectedMilkCategory: 'COW',
        detectedAxesMode: 'FAT_SNF',
        warnings: [],
        cells: [
          {
            id: 'c1',
            fatPercentage: 3.5,
            snfPercentage: 8.5,
            degreePercentage: null,
            ratePerUnit: 34.5,
            confidence: 0.99,
            status: 'VALID',
            reasons: [],
          },
        ],
        summary: { totalExtracted: 1, validCount: 1, uncertainCount: 0, missingCount: 0, invalidCount: 0 },
        diagnostics: { providerDurationMs: 1400, totalDurationMs: 1600, retryCount: 0, retryable: false },
        requiresAdminReview: true,
        autoPublished: false,
      },
    } as any)

    fireEvent.click(screen.getByRole('button', { name: /Retry OCR Extraction/i }))
    await waitFor(() => {
      expect(screen.getByDisplayValue('34.5')).toBeTruthy()
    })
    expect(extractSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        milkCategory: 'COW',
        centerId: 'center-shivshakti',
        fileName: 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg',
      })
    )
  })
})
