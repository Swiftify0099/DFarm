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
import { ApiError, clearStoredAuth, setStoredAuth, classifyOcrError } from '@/api/client'
import {
  prepareOcrFilePayload,
  readJpegExifOrientation,
  inspectImageDimensionsFromBytes,
  OCR_MAX_IMAGE_DIMENSION,
} from '@/utils/ocrImage'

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

function buildMinimalPng(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(72)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  // IHDR length (13) + 'IHDR'
  bytes.set([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8)
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width, false)
  view.setUint32(20, height, false)
  return bytes
}

function buildMinimalExifJpeg(orientation: number, width = 1280, height = 960): Uint8Array {
  // SOI + APP1(Exif LE IFD orientation) + SOF0(width, height) + padding
  const bytes = new Uint8Array(96)
  const view = new DataView(bytes.buffer)
  bytes[0] = 0xff
  bytes[1] = 0xd8
  // APP1 marker
  bytes[2] = 0xff
  bytes[3] = 0xe1
  view.setUint16(4, 32, false) // length = 32 (offset 4..35)
  // "Exif\0\0"
  bytes.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 6)
  const tiff = 12
  bytes[tiff] = 0x49 // 'I'
  bytes[tiff + 1] = 0x49 // 'I'
  view.setUint16(tiff + 2, 42, true)
  view.setUint32(tiff + 4, 8, true) // IFD0 offset
  const ifd = tiff + 8
  view.setUint16(ifd, 1, true) // 1 entry
  view.setUint16(ifd + 2, 0x0112, true) // Orientation tag
  view.setUint16(ifd + 4, 3, true) // SHORT
  view.setUint32(ifd + 6, 1, true)
  view.setUint16(ifd + 10, orientation, true)
  // SOF0 marker at offset 36
  bytes[36] = 0xff
  bytes[37] = 0xc0
  view.setUint16(38, 11, false)
  bytes[40] = 8
  view.setUint16(41, height, false)
  view.setUint16(43, width, false)
  return bytes
}

describe('Dairy Admin Vision OCR Timeout Recovery, Preprocessing, Lifecycle & Retry Resilience', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    clearStoredAuth()
    vi.spyOn(api.centers, 'getAll').mockResolvedValue([
      { id: 'center-a', name: 'Vita Center' } as any,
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

  it('performs bounded transient auto-retry (max 2) then classifies NETWORK_CONNECTION_ERROR with Retry & Manual fallback', async () => {
    const extractSpy = vi
      .spyOn(api.rateCharts, 'extractOcr')
      .mockRejectedValue(new TypeError('Failed to fetch'))

    const { container } = renderRateChartPage()
    fireEvent.click(await screen.findByRole('button', { name: /C\. Vision OCR Import/i }))

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(['fake-png'], 'rate-photo.png', { type: 'image/png' })
    fireEvent.change(fileInput, { target: { files: [file] } })

    await waitFor(() => {
      expect(screen.getByText('NETWORK_CONNECTION_ERROR')).toBeTruthy()
      expect(screen.getAllByText(/Could not complete Vision OCR request/i).length).toBeGreaterThanOrEqual(2)
      expect(screen.getByRole('button', { name: /Retry OCR Extraction/i })).toBeTruthy()
      expect(screen.getByRole('button', { name: /Enter Matrix Manually Instead/i })).toBeTruthy()
    })
    // Initial attempt + 2 bounded retries = 3 calls
    expect(extractSpy).toHaveBeenCalledTimes(3)
  })

  it('blocks oversized PDFs (>7 MB), mega-pixel images (>40 MP), and corrupt/empty files cleanly', async () => {
    const oversizedPdf = new File([new Uint8Array(7 * 1024 * 1024 + 1024)], 'huge-chart.pdf', {
      type: 'application/pdf',
    })
    await expect(prepareOcrFilePayload(oversizedPdf)).rejects.toMatchObject({
      name: 'ApiError',
      code: 'DOCUMENT_TOO_LARGE',
      status: 413,
    })

    const emptyImg = new File([], 'empty.jpg', { type: 'image/jpeg' })
    await expect(prepareOcrFilePayload(emptyImg)).rejects.toMatchObject({
      code: 'CORRUPT_IMAGE_FILE',
      status: 400,
    })

    const corruptPng = new File([new Uint8Array(128).fill(0x11)], 'corrupt.png', {
      type: 'image/png',
    })
    await expect(prepareOcrFilePayload(corruptPng)).rejects.toMatchObject({
      code: 'CORRUPT_IMAGE_FILE',
      status: 400,
    })

    const hugePng = new File([buildMinimalPng(8000, 6000) as unknown as BlobPart], 'huge.png', { type: 'image/png' })
    await expect(prepareOcrFilePayload(hugePng)).rejects.toMatchObject({
      code: 'DOCUMENT_TOO_LARGE',
      status: 413,
    })
  })

  it('reads EXIF orientation & PNG/JPEG dimensions cleanly while preserving 2560px decimal legibility threshold', async () => {
    expect(OCR_MAX_IMAGE_DIMENSION).toBe(2560)
    const rotatedJpegBytes = buildMinimalExifJpeg(6, 1600, 1200)
    expect(readJpegExifOrientation(rotatedJpegBytes)).toBe(6)
    expect(inspectImageDimensionsFromBytes(rotatedJpegBytes, 'image/jpeg')).toEqual({ width: 1600, height: 1200 })

    const jpegFile = new File([rotatedJpegBytes as unknown as BlobPart], 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg', {
      type: 'image/jpeg',
    })
    const prepared = await prepareOcrFilePayload(jpegFile)
    expect(prepared.exifOrientation).toBe(6)
    // Oriented 90 deg swaps displayed width/height cleanly
    expect(prepared.originalWidth).toBe(1200)
    expect(prepared.originalHeight).toBe(1600)
    expect(prepared.originalDataUrl).toContain('data:image/jpeg;base64,')
    expect(prepared.preprocessingDurationMs).toBeGreaterThanOrEqual(0)

    const textFile = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    await expect(prepareOcrFilePayload(textFile)).rejects.toMatchObject({
      name: 'ApiError',
      code: 'UNSUPPORTED_DOCUMENT_TYPE',
      status: 400,
    })
  })

  it('classifies auth, quota, timeout, invalid response, cancel, and network errors accurately', () => {
    expect(
      classifyOcrError(new ApiError('Bad API key', 'VISION_OCR_PROVIDER_ERROR', 502, { authError: true })).code
    ).toBe('VISION_OCR_PROVIDER_AUTH_ERROR')
    expect(
      classifyOcrError(new ApiError('Client deadline exceeded', 'CLIENT_REQUEST_TIMEOUT', 408)).code
    ).toBe('CLIENT_REQUEST_TIMEOUT')
    expect(
      classifyOcrError(new ApiError('Backend deadline exceeded', 'BACKEND_REQUEST_TIMEOUT', 504)).code
    ).toBe('BACKEND_REQUEST_TIMEOUT')
    expect(
      classifyOcrError(new ApiError('Provider timed out', 'VISION_OCR_TIMEOUT', 504)).code
    ).toBe('VISION_OCR_TIMEOUT')
    expect(
      classifyOcrError(new ApiError('Quota exhausted', 'VISION_OCR_QUOTA_EXCEEDED', 429)).code
    ).toBe('VISION_OCR_QUOTA_EXCEEDED')
    expect(
      classifyOcrError(new ApiError('Aborted', 'VISION_OCR_CANCELLED', 499)).code
    ).toBe('VISION_OCR_CANCELLED')
    expect(
      classifyOcrError(new ApiError('Bad schema', 'VISION_OCR_INVALID_JSON', 502)).code
    ).toBe('VISION_OCR_INVALID_RESPONSE')
    expect(
      classifyOcrError(new TypeError('Failed to fetch')).code
    ).toBe('NETWORK_CONNECTION_ERROR')
  })

  it('does not auto-retry HTTP 401 auth errors and preserves file/category/scope for manual Retry after transient recovery', async () => {
    const extractSpy = vi
      .spyOn(api.rateCharts, 'extractOcr')
      .mockRejectedValueOnce(
        new ApiError('Invalid key', 'VISION_OCR_PROVIDER_ERROR', 502, {
          authError: true,
          providerHttpStatus: 401,
          failureLayer: 'PROVIDER_AUTH',
        })
      )

    const { container } = renderRateChartPage()
    fireEvent.click(await screen.findByRole('button', { name: /C\. Vision OCR Import/i }))

    const selects = container.querySelectorAll('select')
    fireEvent.change(selects[0], { target: { value: 'BUFFALO' } })
    fireEvent.change(selects[1], { target: { value: 'center-a' } })

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(['fake-jpg'], 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg', { type: 'image/jpeg' })
    fireEvent.change(fileInput, { target: { files: [file] } })

    await waitFor(() => {
      expect(screen.getByText('VISION_OCR_PROVIDER_AUTH_ERROR')).toBeTruthy()
      expect(screen.getByText(/Failure layer: PROVIDER_AUTH/i)).toBeTruthy()
      expect(screen.getByText(/Retryable: NO/i)).toBeTruthy()
    })
    // Auth error must never auto-retry
    expect(extractSpy).toHaveBeenCalledTimes(1)

    // Subsequent manual Retry preserves BUFFALO, center-a, and fileName cleanly
    extractSpy.mockResolvedValueOnce({
      success: true,
      data: {
        provider: 'OPENAI_COMPATIBLE',
        modelId: 'qwen/qwen3.7-flash',
        milkCategory: 'BUFFALO',
        axesMode: 'FAT_SNF',
        detectedMilkCategory: 'BUFFALO',
        detectedAxesMode: 'FAT_SNF',
        categoryMismatch: false,
        axesMismatch: false,
        warnings: [],
        cells: [
          { id: 'c1', fatPercentage: 6.0, snfPercentage: 8.5, degreePercentage: null, ratePerUnit: 54.75, confidence: 0.99, status: 'VALID', reasons: [] },
        ],
        summary: { totalExtracted: 1, validCount: 1, uncertainCount: 0, missingCount: 0, invalidCount: 0 },
        diagnostics: { providerDurationMs: 1200, totalDurationMs: 1450, retryCount: 0, retryable: false },
        requiresAdminReview: true,
        autoPublished: false,
      },
    } as any)

    fireEvent.click(screen.getByRole('button', { name: /Retry OCR Extraction/i }))
    await waitFor(() => {
      expect(screen.getByDisplayValue('54.75')).toBeTruthy()
      expect(screen.getByText(/OCR Request: completed/i)).toBeTruthy()
    })
    expect(extractSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        milkCategory: 'BUFFALO',
        centerId: 'center-a',
        fileName: 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg',
      })
    )
  })

  it('prevents duplicate concurrent submissions and ignores late responses resolved after user Cancel', async () => {
    let resolveDelayed!: (value: any) => void
    const extractSpy = vi.spyOn(api.rateCharts, 'extractOcr').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDelayed = resolve
        })
    )

    const { container } = renderRateChartPage()
    fireEvent.click(await screen.findByRole('button', { name: /C\. Vision OCR Import/i }))

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    const file1 = new File(['chart-1'], 'chart1.jpg', { type: 'image/jpeg' })
    const file2 = new File(['chart-2'], 'chart2.jpg', { type: 'image/jpeg' })

    fireEvent.change(fileInput, { target: { files: [file1] } })
    await waitFor(() => {
      expect(extractSpy).toHaveBeenCalledTimes(1)
      expect(screen.getByRole('button', { name: /Cancel OCR Extraction/i })).toBeTruthy()
    })
    // Second concurrent upload must be blocked while in flight
    fireEvent.change(fileInput, { target: { files: [file2] } })
    expect(extractSpy).toHaveBeenCalledTimes(1)

    // Cancel request
    fireEvent.click(screen.getByRole('button', { name: /Cancel OCR Extraction/i }))
    await waitFor(() => {
      expect(screen.getByText('VISION_OCR_CANCELLED')).toBeTruthy()
    })

    // Late response resolves after cancel -> must NOT overwrite UI with stale preview rows
    resolveDelayed({
      success: true,
      data: {
        provider: 'OPENAI_COMPATIBLE',
        modelId: 'qwen/qwen3.7-flash',
        milkCategory: 'COW',
        axesMode: 'FAT_SNF',
        warnings: [],
        cells: [
          { id: 'late-1', fatPercentage: 4.0, snfPercentage: 8.5, degreePercentage: null, ratePerUnit: 99.99, confidence: 0.99, status: 'VALID', reasons: [] },
        ],
        summary: { totalExtracted: 1, validCount: 1, uncertainCount: 0, missingCount: 0, invalidCount: 0 },
        requiresAdminReview: true,
        autoPublished: false,
      },
    })

    await new Promise((r) => setTimeout(r, 40))
    expect(screen.queryByDisplayValue('99.99')).toBeNull()
    expect(screen.getByText('VISION_OCR_CANCELLED')).toBeTruthy()
  })

  it('flags mismatched BUFFALO source chart against COW selection and prevents duplicate Draft creation', async () => {
    let resolveDraft!: (v: any) => void
    const createDraftSpy = vi.spyOn(api.rateCharts, 'createDraftVersion').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDelayedDraft = resolve
        })
    )
    let resolveDelayedDraft: (v: any) => void = (v) => {
      resolveDraft = () => v
      void resolveDraft
    }

    vi.spyOn(api.rateCharts, 'extractOcr').mockResolvedValueOnce({
      success: true,
      data: {
        provider: 'OPENAI_COMPATIBLE',
        modelId: 'qwen/qwen3.7-flash',
        milkCategory: 'COW',
        axesMode: 'FAT_SNF',
        detectedMilkCategory: 'BUFFALO',
        detectedAxesMode: 'FAT_SNF',
        targetMilkCategory: 'COW',
        targetAxesMode: 'FAT_SNF',
        categoryMismatch: true,
        axesMismatch: false,
        sourceDocumentTitle: 'Buffalo Union Rate Chart',
        warnings: ['Detected source chart category BUFFALO conflicts with selected target COW.'],
        cells: [
          { id: 'c1', fatPercentage: 6.5, snfPercentage: 9.0, degreePercentage: null, ratePerUnit: 58.5, confidence: 0.98, status: 'VALID', reasons: [] },
        ],
        summary: { totalExtracted: 1, validCount: 1, uncertainCount: 0, missingCount: 0, invalidCount: 0 },
        requiresAdminReview: true,
        autoPublished: false,
      },
    } as any)

    const { container } = renderRateChartPage()
    fireEvent.click(await screen.findByRole('button', { name: /C\. Vision OCR Import/i }))

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(fileInput, { target: { files: [new File(['img'], 'mismatched.jpg', { type: 'image/jpeg' })] } })

    await waitFor(() => {
      expect(screen.getByText('Source Milk Category Mismatch')).toBeTruthy()
    })

    // Confirm and save Draft -> rapid second click blocked by lock
    fireEvent.click(screen.getByRole('button', { name: /Use Detected Category \(BUFFALO\)/i }))
    const confirmCheckbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement
    fireEvent.click(confirmCheckbox)

    const saveBtn = screen.getByRole('button', { name: /Confirm & Save as Draft/i })
    fireEvent.click(saveBtn)
    fireEvent.click(saveBtn)

    await waitFor(() => {
      expect(createDraftSpy).toHaveBeenCalledTimes(1)
    })
    resolveDelayedDraft({ success: true, data: { id: 'v1', versionId: 'v1', status: 'DRAFT' } })
  })

  it('flags legacySyncFallback explicitly when connected backend returns 404 on /ocr-jobs and fails with legacy 51000ms timeout', async () => {
    setStoredAuth('tok-1', mockUser.dairyId, mockUser)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const urlStr = String(url)
      if (urlStr.includes('/rate-charts/ocr-jobs')) {
        return new Response(JSON.stringify({ success: false, error: 'Route not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (urlStr.includes('/rate-charts/ocr-extract')) {
        return new Response(
          JSON.stringify({
            success: false,
            error: {
              code: 'VISION_OCR_TIMEOUT',
              message: 'Vision OCR extraction timed out after 51000ms',
            },
          }),
          { status: 504, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (urlStr.includes('/centers')) {
        return new Response(JSON.stringify({ success: true, data: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ success: true, data: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const { container } = renderRateChartPage()
    fireEvent.click(await screen.findByRole('button', { name: /C\. Vision OCR Import/i }))

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(fileInput, {
      target: { files: [new File(['fake-jpg'], 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg', { type: 'image/jpeg' })] },
    })

    await waitFor(() => {
      expect(screen.getByText('VISION_OCR_TIMEOUT')).toBeTruthy()
      expect(screen.getByText(/Stale Backend Detected/i)).toBeTruthy()
      expect(screen.getByText(/Deploy the updated backend branch to Render/i)).toBeTruthy()
    })
    expect(fetchSpy).toHaveBeenCalled()
  })
})
