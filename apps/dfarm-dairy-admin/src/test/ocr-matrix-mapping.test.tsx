// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

const mockUser = {
  id: 'admin-matrix-1',
  mobileNumber: '+919999999999',
  fullName: 'Viraj Admin',
  dairyId: 'dairy-viraj-uuid',
  dairyName: 'Viraj Dairy Limited, Vita',
  dairyCode: 'VDL-01',
  isPrimaryAdmin: true,
  role: 'PRIMARY_DAIRY_ADMIN' as const,
  permissions: ['rate_charts:manage', 'CREATE_RATE_CHART', 'VIEW_RATE_CHARTS'],
  lastLoginAt: new Date().toISOString(),
  sessionToken: 'tok-viraj',
}

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isAuthenticated: true,
    timezone: 'Asia/Kolkata',
    serverBusinessDate: '2026-02-22',
    hasPermission: () => true,
  }),
  formatDateInTz: () => '2026-02-22',
}))

import { RateChartManagement } from '@/pages/rate-charts/RateChartManagement'
import { api } from '@/api'
import {
  detectDocumentBoundsFromPixels,
  estimateTableSkewFromPixels,
} from '@/utils/ocrImage'
import { analyzeRateMatrixCompleteness } from '@dfarm/shared-types'

const SNF_HEADERS = [8.5, 8.6, 8.7, 8.8, 8.9, 9.0, 9.1, 9.2, 9.3, 9.4, 9.5]
const FIRST_ROW_RATES = [49.30, 50.30, 51.30, 52.30, 52.90, 53.50, 53.55, 53.60, 53.65, 53.70, 53.75]
const SECOND_ROW_RATES = [49.60, 50.60, 51.60, 52.60, 53.20, 53.80, 53.85, 53.90, 53.95, 54.00, 54.05]
const LAST_ROW_RATES = [64.50, 65.50, 66.50, 67.50, 68.50, 69.50, 69.55, 69.60, 69.65, 69.70, 69.75]

function build451Cells() {
  const cells: Array<{
    id: string
    fatPercentage: number
    snfPercentage: number
    degreePercentage: null
    ratePerUnit: number
    confidence: number
    status: 'VALID' | 'UNCERTAIN' | 'MISSING' | 'INVALID'
    reasons: string[]
    rawText: null
  }> = []
  let idx = 1
  for (let i = 0; i <= 40; i++) {
    const fat = Number((6.0 + i * 0.1).toFixed(1))
    const rates =
      i === 0
        ? FIRST_ROW_RATES
        : i === 1
          ? SECOND_ROW_RATES
          : i === 40
            ? LAST_ROW_RATES
            : (() => {
                const base = Number((49.3 + i * 0.38).toFixed(2))
                return [
                  base,
                  Number((base + 1).toFixed(2)),
                  Number((base + 2).toFixed(2)),
                  Number((base + 3).toFixed(2)),
                  Number((base + 4).toFixed(2)),
                  Number((base + 5).toFixed(2)),
                  Number((base + 5.05).toFixed(2)),
                  Number((base + 5.1).toFixed(2)),
                  Number((base + 5.15).toFixed(2)),
                  Number((base + 5.2).toFixed(2)),
                  Number((base + 5.25).toFixed(2)),
                ]
              })()
    SNF_HEADERS.forEach((snf, colIdx) => {
      cells.push({
        id: `viraj-cell-${idx++}`,
        fatPercentage: fat,
        snfPercentage: snf,
        degreePercentage: null,
        ratePerUnit: rates[colIdx]!,
        confidence: 0.99,
        status: 'VALID',
        reasons: [],
        rawText: null,
      })
    })
  }
  return cells
}

function renderRateChartPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RateChartManagement />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Dairy Admin 2D Matrix Review Grid, Category Mismatch Gate & Screenshot Preprocessing', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(api.centers, 'getAll').mockResolvedValue([{ id: 'center-vita', name: 'Vita Center' } as any])
    vi.spyOn(api.rateCharts, 'getAllWithMeta').mockResolvedValue({
      charts: [],
      meta: { canSelfApprove: true, otherCheckersCount: 0 },
    })
    vi.spyOn(api.measurementConfig, 'get').mockResolvedValue({
      success: true,
      data: {
        activeConfig: {
          versionNumber: 1,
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

  it('G1. renders 41x11 (451-cell) 2D Matrix Grid with exact headers, values, original image comparison, zero false duplicate warnings, and category mismatch gate', async () => {
    const cells451 = build451Cells()
    const completeness = analyzeRateMatrixCompleteness(cells451, 'FAT_SNF')
    expect(completeness.expectedCellCount).toBe(451)
    expect(completeness.isComplete).toBe(true)

    vi.spyOn(api.rateCharts, 'extractOcr').mockResolvedValueOnce({
      success: true,
      data: {
        provider: 'GOOGLE_GEMINI',
        modelId: 'gemini-helium',
        milkCategory: 'COW',
        axesMode: 'FAT_SNF',
        detectedMilkCategory: 'BUFFALO',
        detectedAxesMode: 'FAT_SNF',
        targetMilkCategory: 'COW',
        targetAxesMode: 'FAT_SNF',
        categoryMismatch: true,
        axesMismatch: false,
        sourceDocumentTitle: 'विराज डेअरी लिमिटेड, विटा — म्हैस दूध दरपत्रक',
        printedEffectiveDate: '2026-02-22',
        matrixCompleteness: completeness,
        warnings: [],
        cells: cells451,
        summary: { totalExtracted: 451, validCount: 451, uncertainCount: 0, missingCount: 0, invalidCount: 0 },
        requiresAdminReview: true,
        autoPublished: false,
      },
    } as any)

    const { container } = renderRateChartPage()
    fireEvent.click(await screen.findByRole('button', { name: /C\. Vision OCR Import/i }))

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(fileInput, {
      target: { files: [new File(['fake-screenshot'], 'viraj-phone-screenshot.png', { type: 'image/png' })] },
    })

    const grid = await screen.findByTestId('ocr-matrix-grid')
    const inputs = within(grid).getAllByRole('spinbutton') as HTMLInputElement[]
    expect(inputs.length).toBe(451)

    // Verify all 11 SNF column headers and 41 Fat row headers
    const colHeaderEls = Array.from(grid.querySelectorAll('thead th[scope="col"]'))
    expect(colHeaderEls.slice(1).map((el) => el.textContent?.trim())).toEqual(
      SNF_HEADERS.map((s) => s.toFixed(1))
    )
    const rowHeaderEls = Array.from(grid.querySelectorAll('tbody th[scope="row"]'))
    expect(rowHeaderEls.map((el) => el.textContent?.trim())).toEqual(
      Array.from({ length: 41 }, (_, i) => (6.0 + i * 0.1).toFixed(1))
    )

    // Verify exact boundary & precision values
    expect((within(grid).getByTestId('ocr-matrix-cell-6.0-8.5') as HTMLInputElement).value).toBe('49.3')
    expect((within(grid).getByTestId('ocr-matrix-cell-6.0-9.1') as HTMLInputElement).value).toBe('53.55')
    expect((within(grid).getByTestId('ocr-matrix-cell-6.0-9.5') as HTMLInputElement).value).toBe('53.75')
    expect((within(grid).getByTestId('ocr-matrix-cell-10.0-8.5') as HTMLInputElement).value).toBe('64.5')
    expect((within(grid).getByTestId('ocr-matrix-cell-10.0-9.5') as HTMLInputElement).value).toBe('69.75')

    // Zero false duplicate warnings
    expect(screen.queryByText(/Duplicate axis coordinate/i)).toBeNull()
    expect(screen.queryByText(/Incomplete or Duplicate Matrix Grid/i)).toBeNull()

    // Original uploaded image preserved side-by-side
    expect(screen.getByAltText(/Uploaded rate chart viraj-phone-screenshot\.png/i)).toBeTruthy()

    // Category mismatch safeguard: Draft button stays disabled even after checking manual review checkbox until operator resolves mismatch!
    expect(screen.getByText('Source Milk Category Mismatch')).toBeTruthy()
    const reviewCheckbox = screen.getByLabelText(/I have visually verified the milk category/i) as HTMLInputElement
    fireEvent.click(reviewCheckbox)
    const saveDraftBtn = screen.getByRole('button', { name: /Confirm & Save as Draft/i }) as HTMLButtonElement
    expect(saveDraftBtn.disabled).toBe(true)

    // Operator chooses detected BUFFALO category -> Draft button becomes enabled (still Draft-only!)
    fireEvent.click(screen.getByRole('button', { name: /Use Detected Category \(BUFFALO\)/i }))
    // Re-confirm review after category change
    fireEvent.click(screen.getByLabelText(/I have visually verified the milk category/i))
    expect((screen.getByRole('button', { name: /Confirm & Save as Draft/i }) as HTMLButtonElement).disabled).toBe(false)
  }, 15000)

  it('G2. renders missing cells as editable in 2D grid without inventing rates, and flags duplicate coordinates', async () => {
    const cells451 = build451Cells()
    const fullCompleteness = analyzeRateMatrixCompleteness(cells451, 'FAT_SNF')
    const missingOneCells = cells451.filter((c) => !(c.fatPercentage === 6.0 && c.snfPercentage === 9.1))
    expect(missingOneCells.length).toBe(450)

    vi.spyOn(api.rateCharts, 'extractOcr').mockResolvedValueOnce({
      success: true,
      data: {
        provider: 'GOOGLE_GEMINI',
        modelId: 'gemini-helium',
        milkCategory: 'BUFFALO',
        axesMode: 'FAT_SNF',
        detectedMilkCategory: 'BUFFALO',
        detectedAxesMode: 'FAT_SNF',
        matrixCompleteness: {
          ...fullCompleteness,
          actualCellCount: 450,
          uniqueCoordinateCount: 450,
          missingCount: 1,
          missingCoordinatesSample: ['Fat=6.0%,SNF=9.1%'],
          isComplete: false,
        },
        warnings: [],
        cells: missingOneCells,
        summary: { totalExtracted: 450, validCount: 450, uncertainCount: 0, missingCount: 0, invalidCount: 0 },
        requiresAdminReview: true,
        autoPublished: false,
      },
    } as any)

    const { container } = renderRateChartPage()
    fireEvent.click(await screen.findByRole('button', { name: /C\. Vision OCR Import/i }))
    fireEvent.change(container.querySelector('select')!, { target: { value: 'BUFFALO' } })
    fireEvent.change(container.querySelector('input[type="file"]')!, {
      target: { files: [new File(['img'], 'missing-cell.png', { type: 'image/png' })] },
    })

    const grid = await screen.findByTestId('ocr-matrix-grid')
    const missingInput = within(grid).getByTestId('ocr-matrix-cell-6.0-9.1') as HTMLInputElement
    expect(missingInput.value).toBe('')
    expect(screen.getByText(/Incomplete or Duplicate Matrix Grid/i)).toBeTruthy()

    // Operator manually enters 53.55 into the missing cell -> matrix becomes complete (451/451)
    fireEvent.change(missingInput, { target: { value: '53.55' } })
    await waitFor(() => {
      expect((within(grid).getByTestId('ocr-matrix-cell-6.0-9.1') as HTMLInputElement).value).toBe('53.55')
      expect(screen.queryByText(/Incomplete or Duplicate Matrix Grid/i)).toBeNull()
    })
  })

  it('G3. flags duplicate coordinate badge and warning in 2D matrix review UI', async () => {
    const cells451 = build451Cells()
    const dupCell = { ...cells451[0]!, id: 'viraj-dup-cell' }
    const cellsWithDup = [...cells451, dupCell]
    const dupCompleteness = analyzeRateMatrixCompleteness(cellsWithDup, 'FAT_SNF')
    expect(dupCompleteness.duplicateCount).toBe(1)

    vi.spyOn(api.rateCharts, 'extractOcr').mockResolvedValueOnce({
      success: true,
      data: {
        provider: 'GOOGLE_GEMINI',
        modelId: 'gemini-helium',
        milkCategory: 'BUFFALO',
        axesMode: 'FAT_SNF',
        detectedMilkCategory: 'BUFFALO',
        detectedAxesMode: 'FAT_SNF',
        matrixCompleteness: dupCompleteness,
        warnings: [],
        cells: cellsWithDup,
        summary: { totalExtracted: 452, validCount: 450, uncertainCount: 2, missingCount: 0, invalidCount: 0 },
        requiresAdminReview: true,
        autoPublished: false,
      },
    } as any)

    const { container } = renderRateChartPage()
    fireEvent.click(await screen.findByRole('button', { name: /C\. Vision OCR Import/i }))
    fireEvent.change(container.querySelector('select')!, { target: { value: 'BUFFALO' } })
    fireEvent.change(container.querySelector('input[type="file"]')!, {
      target: { files: [new File(['img'], 'dup-cell.png', { type: 'image/png' })] },
    })

    const grid = await screen.findByTestId('ocr-matrix-grid')
    expect(within(grid).getByText('×2')).toBeTruthy()
    expect(screen.getByText(/Incomplete or Duplicate Matrix Grid/i)).toBeTruthy()
    expect(screen.getByText(/Duplicate sample: Fat=6\.0%,SNF=8\.5%/i)).toBeTruthy()
  }, 15000)

  it('G4. detects scanned document bounds inside black phone-screenshot chrome and estimates table skew angle', () => {
    const w = 200
    const h = 300
    const rgba = new Uint8ClampedArray(w * h * 4)
    // Fill black viewer background
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4 + 3] = 255
    }
    // Draw small white top status/toolbar icons & floating edit button (must be ignored!)
    for (let y = 10; y < 22; y++) {
      for (let x = 15; x < 45; x++) {
        const o = (y * w + x) * 4
        rgba[o] = 255; rgba[o + 1] = 255; rgba[o + 2] = 255
      }
    }
    for (let y = 265; y < 285; y++) {
      for (let x = 160; x < 185; x++) {
        const o = (y * w + x) * 4
        rgba[o] = 255; rgba[o + 1] = 255; rgba[o + 2] = 255
      }
    }
    // Draw white scanned document sheet (x: 20..179, y: 50..249)
    for (let y = 50; y < 250; y++) {
      for (let x = 20; x < 180; x++) {
        const o = (y * w + x) * 4
        rgba[o] = 248; rgba[o + 1] = 248; rgba[o + 2] = 248
      }
    }
    const bounds = detectDocumentBoundsFromPixels(rgba, w, h)
    expect(bounds).not.toBeNull()
    expect(bounds!.y).toBeLessThanOrEqual(50)
    expect(bounds!.y).toBeGreaterThanOrEqual(42)
    expect(bounds!.x).toBeLessThanOrEqual(20)
    expect(bounds!.x).toBeGreaterThanOrEqual(12)
    expect(bounds!.y + bounds!.height).toBeGreaterThanOrEqual(250)
    expect(bounds!.x + bounds!.width).toBeGreaterThanOrEqual(180)
    expect(bounds!.areaRatio).toBeLessThan(0.8)

    // Full-frame bright document should NOT be cropped
    const whitePage = new Uint8ClampedArray(100 * 100 * 4).fill(250)
    expect(detectDocumentBoundsFromPixels(whitePage, 100, 100)).toBeNull()

    // Skew estimation: lines tilted by +4° should return correction near -4°
    const sw = 200
    const sh = 200
    const tilted = new Uint8ClampedArray(sw * sh * 4)
    for (let i = 0; i < sw * sh; i++) {
      tilted[i * 4] = 255; tilted[i * 4 + 1] = 255; tilted[i * 4 + 2] = 255; tilted[i * 4 + 3] = 255
    }
    const rad = (4 * Math.PI) / 180
    for (const y0 of [40, 65, 90, 115, 140, 165]) {
      for (let x = 20; x < 180; x++) {
        const y = Math.round(y0 + (x - 100) * Math.tan(rad))
        if (y >= 0 && y < sh) {
          const o = (y * sw + x) * 4
          tilted[o] = 20; tilted[o + 1] = 20; tilted[o + 2] = 20
        }
      }
    }
    const est = estimateTableSkewFromPixels(tilted, sw, sh)
    expect(Math.abs(est - -4)).toBeLessThanOrEqual(1.0)
  })
})
