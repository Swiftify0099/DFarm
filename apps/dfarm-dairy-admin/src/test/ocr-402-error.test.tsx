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
    serverBusinessDate: '2026-12-06',
    hasPermission: () => true,
  }),
  formatDateInTz: () => '2026-12-06',
}))

import { RateChartManagement } from '@/pages/rate-charts/RateChartManagement'
import { api } from '@/api'
import { ApiError } from '@/api/client'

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

describe('Dairy Admin Rate Chart Vision OCR HTTP 402 & Draft-Only Safeguard', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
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
          degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE',
          degreeUnit: 'CLR',
          pricingAxesMode: 'FAT_SNF',
          morningShiftStartHour: 4,
          morningShiftEndHour: 15,
        },
        history: [],
      },
    } as any)
  })

  afterEach(() => {
    cleanup()
  })

  it('displays billing/credits-specific operator message on VISION_OCR_INSUFFICIENT_CREDITS', async () => {
    vi.spyOn(api.rateCharts, 'extractOcr').mockRejectedValue(
      new ApiError(
        'Vision OCR provider rejected the request (HTTP 402): available provider account credits are exhausted.',
        'VISION_OCR_INSUFFICIENT_CREDITS',
        502,
        {
          upstreamStatus: 402,
          metadata: {
            reason: 'ACCOUNT_CREDITS_EXHAUSTED',
            limit_source: 'ACCOUNT_CREDITS',
            remedy_hint: 'Add credits in OpenRouter billing',
          },
        },
      ),
    )

    const { container } = renderRateChartPage()

    fireEvent.click(await screen.findByRole('button', { name: /C\. Vision OCR Import/i }))
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    expect(fileInput).toBeTruthy()

    const file = new File(['fake-png'], 'chart.png', { type: 'image/png' })
    fireEvent.change(fileInput, { target: { files: [file] } })

    await waitFor(() => {
      expect(screen.getAllByText(/account credits are exhausted/i).length).toBeGreaterThanOrEqual(2)
      expect(screen.getAllByText(/Add credits in OpenRouter billing/i).length).toBeGreaterThanOrEqual(2)
      expect(screen.queryByText(/Verify the configured model ID/i)).toBeNull()
    })
  })

  it('displays Retry-After wait hint for in-flight budget 402 without retrying automatically or leaking secrets', async () => {
    const extractSpy = vi.spyOn(api.rateCharts, 'extractOcr').mockRejectedValue(
      new ApiError(
        'Vision OCR provider rejected the request (HTTP 402): in-flight request spending budget is exhausted.',
        'VISION_OCR_INSUFFICIENT_CREDITS',
        502,
        {
          upstreamStatus: 402,
          retryAfter: '45',
          metadata: {
            reason: 'IN_FLIGHT_BUDGET_EXHAUSTED',
            limit_source: 'IN_FLIGHT_BUDGET',
            remedy_hint: 'Wait briefly or add credits before retrying',
          },
        },
      ),
    )

    const { container } = renderRateChartPage()

    fireEvent.click(await screen.findByRole('button', { name: /C\. Vision OCR Import/i }))
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(['fake-png'], 'chart.png', { type: 'image/png' })
    fireEvent.change(fileInput, { target: { files: [file] } })

    await waitFor(() => {
      expect(screen.getAllByText(/in-flight request spending budget is exhausted/i).length).toBeGreaterThanOrEqual(2)
      expect(screen.getAllByText(/Wait briefly or add credits before retrying/i).length).toBeGreaterThanOrEqual(2)
      expect(screen.getAllByText(/Retry after: 45s\./i).length).toBeGreaterThanOrEqual(2)
    })
    expect(extractSpy).toHaveBeenCalledTimes(1)
  })

  it('displays free-tier quota limitation message on HTTP 429 VISION_OCR_QUOTA_EXCEEDED without retrying', async () => {
    const extractSpy = vi.spyOn(api.rateCharts, 'extractOcr').mockRejectedValue(
      new ApiError(
        'Vision OCR free-tier quota or rate limit exceeded (HTTP 429). Paid fallback is disabled (X-Free-Fallback: false) so no paid model was used.',
        'VISION_OCR_QUOTA_EXCEEDED',
        429,
        {
          upstreamStatus: 429,
          quotaExhausted: true,
          paidFallbackDisabled: true,
          retryAfter: '60',
          metadata: {
            reason: 'FREE_QUOTA_OR_RATE_LIMIT_EXCEEDED',
            limit_source: 'FREE_TIER_QUOTA',
            remedy_hint: 'Free quota exhausted; wait for RPM/daily reset (00:00 UTC) rather than switching to paid routing',
          },
        },
        60,
      ),
    )

    const { container } = renderRateChartPage()

    fireEvent.click(await screen.findByRole('button', { name: /C\. Vision OCR Import/i }))
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(['fake-png'], 'chart.png', { type: 'image/png' })
    fireEvent.change(fileInput, { target: { files: [file] } })

    await waitFor(() => {
      expect(screen.getAllByText(/free-tier quota or rate limit exceeded/i).length).toBeGreaterThanOrEqual(2)
      expect(screen.getAllByText(/Paid fallback is disabled/i).length).toBeGreaterThanOrEqual(2)
      expect(screen.getAllByText(/Retry after: 60s\./i).length).toBeGreaterThanOrEqual(2)
    })
    expect(extractSpy).toHaveBeenCalledTimes(1)
  })

  it('keeps valid Vision OCR extraction as un-published draft preview requiring human review', async () => {
    const activateSpy = vi.spyOn(api.rateCharts, 'activateVersion')
    vi.spyOn(api.rateCharts, 'extractOcr').mockResolvedValue({
      success: true,
      data: {
        provider: 'OPENAI_COMPATIBLE',
        modelId: 'openai/gpt-4.1-mini',
        milkCategory: 'COW',
        axesMode: 'FAT_SNF',
        warnings: [],
        cells: [
          {
            id: 'ocr-cell-1',
            fatPercentage: 4.0,
            snfPercentage: 8.5,
            degreePercentage: null,
            ratePerUnit: 44.5,
            confidence: 0.96,
            status: 'VALID',
            reasons: [],
            rawText: null,
          },
        ],
        summary: {
          totalExtracted: 1,
          validCount: 1,
          uncertainCount: 0,
          missingCount: 0,
          invalidCount: 0,
        },
        requiresAdminReview: true,
        autoPublished: false,
      },
    })

    const { container } = renderRateChartPage()
    fireEvent.click(await screen.findByRole('button', { name: /C\. Vision OCR Import/i }))
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(['fake-png'], 'chart.png', { type: 'image/png' })
    fireEvent.change(fileInput, { target: { files: [file] } })

    await waitFor(() => {
      expect(screen.getByText(/openai\/gpt-4\.1-mini/i)).toBeTruthy()
      expect(screen.getByText(/Valid: 1/i)).toBeTruthy()
    })
    expect(activateSpy).not.toHaveBeenCalled()
  })

  it('displays truncation diagnostics and crop/split guidance on VISION_OCR_TRUNCATED_RESPONSE', async () => {
    vi.spyOn(api.rateCharts, 'extractOcr').mockRejectedValue(
      new ApiError(
        'Vision OCR response appears truncated before completing valid JSON (finish_reason=length, max_tokens=32768).',
        'VISION_OCR_TRUNCATED_RESPONSE',
        502,
        {
          finishReason: 'length',
          maxTokensUsed: 32768,
          retryUsed: true,
        },
      ),
    )

    const { container } = renderRateChartPage()
    fireEvent.click(await screen.findByRole('button', { name: /C\. Vision OCR Import/i }))
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(['fake-jpg'], 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg', { type: 'image/jpeg' })
    fireEvent.change(fileInput, { target: { files: [file] } })

    await waitFor(() => {
      expect(screen.getByText('VISION_OCR_TRUNCATED_RESPONSE')).toBeTruthy()
      expect(screen.getAllByText(/finish_reason=length/i).length).toBeGreaterThanOrEqual(2)
      expect(screen.getAllByText(/max_tokens=32768/i).length).toBeGreaterThanOrEqual(2)
      expect(screen.getByText(/Auto-retry attempted/i)).toBeTruthy()
      expect(screen.getByText(/Crop the image into smaller FAT\/SNF sections/i)).toBeTruthy()
    })
  })
})
