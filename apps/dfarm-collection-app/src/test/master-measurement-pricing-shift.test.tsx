// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { RateChartCacheItem, CustomerIdentity } from '@/types'
import { localDB } from '@/services/local-storage'
import { ratesApi } from '@/api/client'

const virajBuffaloCells = [
  { fat: 6.0, snf: 8.5, degree: null, ratePerLiter: 49.30 },
  { fat: 6.0, snf: 9.5, degree: null, ratePerLiter: 53.75 },
  { fat: 7.0, snf: 9.0, degree: null, ratePerLiter: 60.50 },
  { fat: 10.0, snf: 8.5, degree: null, ratePerLiter: 64.50 },
  { fat: 10.0, snf: 9.5, degree: null, ratePerLiter: 69.75 },
]

const buffaloChart: RateChartCacheItem = {
  id: 'dairy-1_buffalo_center_center-a',
  chartId: 'chart-buf-1',
  versionId: 'ver-buf-1',
  versionNumber: 1,
  version: 1,
  dairyId: 'dairy-1',
  centerId: 'center-a',
  centerScope: 'CENTER_SPECIFIC',
  milkCategory: 'BUFFALO',
  pricingType: 'GRID',
  axesMode: 'FAT_SNF',
  baseFat: 6.0,
  baseSnf: 8.5,
  baseRate: 49.3,
  effectiveFrom: '2026-01-01',
  isActive: true,
  cells: virajBuffaloCells,
}

const cowFatOnlyChart: RateChartCacheItem = {
  id: 'dairy-1_cow_org',
  chartId: 'chart-cow-1',
  versionId: 'ver-cow-1',
  versionNumber: 1,
  version: 1,
  dairyId: 'dairy-1',
  centerId: null,
  centerScope: 'ORGANIZATION_WIDE',
  milkCategory: 'COW',
  pricingType: 'GRID',
  axesMode: 'FAT_ONLY',
  baseFat: 3.5,
  baseSnf: 0,
  baseRate: 38.0,
  effectiveFrom: '2026-01-01',
  isActive: true,
  cells: [
    { fat: 3.5, snf: null, degree: null, ratePerLiter: 38.0 },
    { fat: 4.0, snf: null, degree: null, ratePerLiter: 42.0 },
  ],
}

const mockUpdateMeasurements = vi.fn()

const testState = {
  measurementConfig: {
    id: 'mc-1',
    organizationId: 'dairy-1',
    centerId: null as string | null,
    versionNumber: 6,
    isActive: true,
    fatEnabled: true,
    fatRequired: true,
    fatUsedForRate: true,
    snfEnabled: true,
    snfRequired: false,
    snfUsedForRate: true,
    degreeEnabled: false,
    degreeRequired: false,
    degreeUsedForRate: false,
    degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE' as const,
    degreeUnit: 'CLR' as const,
    pricingAxesMode: 'FAT_SNF' as 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE',
    morningShiftStartHour: 5,
    morningShiftEndHour: 12,
    eveningShiftStartHour: 16,
    eveningShiftEndHour: 23,
    fatMin: null as number | null,
    fatMax: null as number | null,
    snfMin: null as number | null,
    snfMax: null as number | null,
    degreeMin: 15,
    degreeMax: 45,
  },
  measurements: {
    milkCategory: 'BUFFALO' as 'COW' | 'BUFFALO',
    fat: 7.0,
    snf: 9.0,
    clrDensity: 28.6 as number | null,
    temperatureCelsius: 27,
    weightLiters: 10,
    analyzerConnected: false,
    scaleConnected: false,
    scaleStable: true,
    opticalLactometerOk: false,
    readingsValid: true,
    validationErrors: [] as string[],
  },
  measurementProvenance: {
    weightSource: 'MANUAL' as const,
    fatSource: 'MANUAL' as const,
    snfSource: 'DERIVED' as 'MACHINE' | 'MANUAL' | 'DERIVED',
    clrSource: 'MANUAL' as 'MACHINE' | 'MANUAL' | 'DERIVED',
    manualOverride: false,
    snfFormulaVersion: 1,
  },
  rateCharts: {
    COW: cowFatOnlyChart as RateChartCacheItem | null,
    BUFFALO: buffaloChart as RateChartCacheItem | null,
  },
  serverTimeContext: {
    serverTime: '2026-12-14T11:30:00.000Z', // 17:00 IST (EVENING open)
    timezone: 'Asia/Kolkata',
    businessDate: '2026-12-14',
    shift: 'EVENING' as 'MORNING' | 'EVENING' | null,
    isCollectionOpen: true,
    morningShiftStartHour: 5,
    morningShiftEndHour: 12,
    eveningShiftStartHour: 16,
    eveningShiftEndHour: 23,
    nextShift: 'MORNING' as const,
    nextWindowLabel: 'Morning shift opens at 05:00',
  },
  activeSession: {
    id: 'ses-1',
    sessionCode: 'SES-2026-12-14-EVENING',
    dairyId: 'dairy-1',
    centerId: 'center-a',
    date: '2026-12-14',
    businessDate: '2026-12-14',
    shift: 'EVENING' as const,
    status: 'OPEN' as const,
    openedAt: '2026-12-14T10:30:00.000Z',
    openingOperatorName: 'Operator',
    deviceId: 'KIOSK-01',
    deviceName: 'Kiosk 1',
    totals: { totalLiters: 0, cowLiters: 0, buffaloLiters: 0, transactionCount: 0, totalAmount: 0 },
  } as any,
}

const sampleBuffaloFarmer: CustomerIdentity = {
  id: 'cust-buf-1',
  customerCode: 'VRJ-101',
  farmerCode: 'VRJ-101',
  fullName: 'Vikram Deshmukh',
  mobileNumber: '+919999999999',
  dairyId: 'dairy-1',
  centerId: 'center-a',
  village: 'Vita',
  milkCategory: 'BUFFALO',
  permittedCategories: ['BUFFALO', 'COW'],
  balanceDue: 100,
  status: 'ACTIVE',
  registrationStatus: 'APPROVED',
  faceEnrolled: true,
  rfidLinked: false,
}

vi.mock('@/context/HardwareContext', () => ({
  useHardware: () => ({
    activeSession: testState.activeSession,
    staleOpenSession: null,
    sessionError: null,
    measurements: testState.measurements,
    measurementProvenance: testState.measurementProvenance,
    setMeasurementProvenance: vi.fn(),
    updateMeasurements: mockUpdateMeasurements,
    tareScale: vi.fn(),
    snfFormula: {
      versionNumber: 1,
      formulaName: 'IS 10083 Standard',
      clrDivisor: 4.0,
      fatCoefficient: 0.21,
      constantOffset: 0.36,
      referenceTempC: 27,
      tempCorrectionPerC: 0.2,
      enableTempCorrection: false,
      minValidClr: 15,
      maxValidClr: 45,
      isDefault: true,
    },
    measurementConfig: testState.measurementConfig,
    rateCharts: testState.rateCharts,
    dairySalesRates: { COW: null, BUFFALO: null },
    activeDairyDebitCard: null,
    clearDairyDebitMode: vi.fn(),
    amcEntitlement: null,
    serverTimeContext: testState.serverTimeContext,
    rateSyncStatus: { synced: true, lastSyncedAt: '2026-12-14T11:25:00.000Z', lastError: null },
    refreshRateCharts: vi.fn(async () => {}),
    refreshSession: vi.fn(async () => {}),
    openSession: vi.fn(async () => testState.activeSession),
    refreshOfflineCount: vi.fn(async () => {}),
    resetIntakeCycle: vi.fn(),
    printReceipt: vi.fn(async () => {}),
    commitCollectionAttempt: vi.fn(),
    isNetworkOnline: true,
    storageQuota: null,
    triggerSync: vi.fn(async () => ({ processed: 0, succeeded: 0, failed: 0 })),
    collectionWorkflowState: 'IDENTIFIED',
    activeAttempt: null,
  }),
}))

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    operator: {
      id: 'op-1',
      fullName: 'Counter Operator',
      role: 'COLLECTION_OPERATOR',
      dairyId: 'dairy-1',
      centerId: 'center-a',
      deviceId: 'KIOSK-01',
      timezone: 'Asia/Kolkata',
    },
  }),
}))

import { MeasurementPanel } from '@/components/workspace/MeasurementPanel'
import { TransactionSummaryPanel } from '@/components/workspace/TransactionSummaryPanel'
import { OpenSessionModal } from '@/pages/sessions/OpenSessionModal'

describe('Master Collection App Regression: Dynamic Measurement Modes, CLR Contract, Viraj Buffalo Matrix & Nullable Shift', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockUpdateMeasurements.mockReset()
  })

  afterEach(() => {
    cleanup()
    testState.rateCharts.COW = cowFatOnlyChart
    testState.rateCharts.BUFFALO = buffaloChart
    testState.measurements.milkCategory = 'BUFFALO'
  })

  it('1. FAT_ONLY hides SNF, Degree, and Auto-Derive SNF checkbox; FAT_SNF shows Qty+FAT+SNF without "Optional" on SNF; FAT_SNF_DEGREE shows all 4 cards', () => {
    testState.measurements.milkCategory = 'COW'
    // FAT_ONLY mode
    testState.measurementConfig = {
      ...testState.measurementConfig,
      snfEnabled: false,
      snfRequired: false,
      snfUsedForRate: false,
      degreeEnabled: false,
      degreeRequired: false,
      degreeUsedForRate: false,
      pricingAxesMode: 'FAT_ONLY',
    }
    const v1 = render(<MeasurementPanel />)
    expect(screen.getByText('Net Volume / Weight')).toBeTruthy()
    expect(screen.getByText('FAT')).toBeTruthy()
    expect(screen.queryByText('SNF')).toBeNull()
    expect(screen.queryByText('Degree (CLR)')).toBeNull()
    expect(screen.queryByText(/Auto-Derive SNF from CLR/i)).toBeNull()
    v1.unmount()

    // FAT_SNF mode with snfRequired=false but snfUsedForRate=true -> MUST NOT say "Optional"
    testState.measurementConfig = {
      ...testState.measurementConfig,
      snfEnabled: true,
      snfRequired: false,
      snfUsedForRate: true,
      degreeEnabled: false,
      degreeRequired: false,
      degreeUsedForRate: false,
      pricingAxesMode: 'FAT_SNF',
    }
    testState.rateCharts.COW = {
      ...cowFatOnlyChart,
      axesMode: 'FAT_SNF',
      baseSnf: 8.5,
      cells: undefined,
    }
    testState.measurements.snf = 0
    testState.measurementProvenance.snfSource = 'MANUAL'
    const v2 = render(<MeasurementPanel />)
    expect(screen.getByText('SNF')).toBeTruthy()
    expect(screen.getByText('Required for Rate')).toBeTruthy()
    expect(screen.queryByText('Optional')).toBeNull()
    expect(screen.queryByText('Degree (CLR)')).toBeNull()
    expect(screen.getByText(/Auto-Derive SNF from CLR/i)).toBeTruthy()
    v2.unmount()

    // FAT_SNF_DEGREE mode -> all 4 cards visible
    testState.measurementConfig = {
      ...testState.measurementConfig,
      snfEnabled: true,
      snfRequired: true,
      snfUsedForRate: true,
      degreeEnabled: true,
      degreeRequired: false,
      degreeUsedForRate: true,
      pricingAxesMode: 'FAT_SNF_DEGREE',
    }
    testState.rateCharts.COW = {
      ...cowFatOnlyChart,
      axesMode: 'FAT_SNF_DEGREE',
      baseSnf: 8.5,
      baseDegree: 28,
      cells: undefined,
    }
    testState.measurements.clrDensity = null
    render(<MeasurementPanel />)
    expect(screen.getByText('SNF')).toBeTruthy()
    expect(screen.getByText('Degree (CLR)')).toBeTruthy()
    expect(screen.getAllByText('Required for Rate').length).toBeGreaterThanOrEqual(1)
  })

  it('2. Viraj Dairy Buffalo 5 cells price accurately, CLR internal derivation does NOT leak clrDensity when degreeEnabled=false', async () => {
    for (const row of virajBuffaloCells) {
      const res = ratesApi.calculateRate('BUFFALO', row.fat, row.snf, buffaloChart, {
        weightLiters: 10,
      })
      expect(res.isValid).toBe(true)
      expect(res.ratePerLiter).toBe(row.ratePerLiter)
    }

    // Check 10L @ 7.0/9.0 = ₹605.00 & saving locally clears clrDensity when degreeEnabled=false
    testState.measurementConfig = {
      ...testState.measurementConfig,
      versionNumber: 6,
      snfEnabled: true,
      snfRequired: true,
      snfUsedForRate: true,
      degreeEnabled: false,
      degreeRequired: false,
      degreeUsedForRate: false,
      pricingAxesMode: 'FAT_SNF',
    }
    testState.measurements = {
      ...testState.measurements,
      milkCategory: 'BUFFALO',
      weightLiters: 10,
      fat: 7.0,
      snf: 9.0,
      clrDensity: 28.6,
    }
    testState.measurementProvenance.snfSource = 'DERIVED'
    testState.serverTimeContext.isCollectionOpen = true
    testState.serverTimeContext.shift = 'EVENING'

    let savedTxn: any = null
    vi.spyOn(localDB, 'getActiveSessionOfflineAuth').mockResolvedValue(null as any)
    vi.spyOn(localDB, 'saveIntakeAtomically').mockImplementation(async (txn) => {
      savedTxn = txn
    })

    const client = new QueryClient()
    render(
      <QueryClientProvider client={client}>
        <TransactionSummaryPanel
          customer={sampleBuffaloFarmer}
          identificationMethod="MANUAL_ENTRY"
          onTransactionSaved={vi.fn()}
        />
      </QueryClientProvider>
    )

    expect(screen.getAllByText(/60\.50/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/605\.00/).length).toBeGreaterThan(0)

    const saveBtn = screen.getByRole('button', { name: /Save|Confirm|Record/i })
    fireEvent.click(saveBtn)

    await waitFor(() => {
      expect(savedTxn).not.toBeNull()
    })
    expect(savedTxn.clrDensity).toBeNull()
    expect(savedTxn.totalAmount).toBe(605.0)
    expect(savedTxn.appliedRatePerLiter).toBe(60.5)
    expect(savedTxn.provenance.snfSource).toBe('DERIVED')
  })

  it('3. Center-specific Measurement Config IDB cache never overwrites org-wide fallback key', async () => {
    const store = new Map<string, any>()
    vi.spyOn(localDB, 'setMetadata').mockImplementation(async (k, v) => {
      store.set(k, v)
    })
    vi.spyOn(localDB, 'getMetadata').mockImplementation(async (k) => store.get(k) ?? null)

    await localDB.setMetadata('measurement_config_dairy-x_org_wide', {
      organizationId: 'dairy-x',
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
    })

    // Simulating center override fetch should not clobber org_wide key
    const centerOverride = {
      organizationId: 'dairy-x',
      centerId: 'center-b',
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
    }
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        success: true,
        data: { activeConfig: centerOverride, source: 'ACTIVE_TENANT_CONFIG' },
      }),
    } as any)

    const { measurementConfigApi } = await import('@/api/client')
    await measurementConfigApi.getDiagnostics('dairy-x', 'center-b')

    const orgCfg = await ratesApi.getCachedMeasurementConfig('dairy-x')
    const centerCfg = await ratesApi.getCachedMeasurementConfig('dairy-x', 'center-b')
    expect(orgCfg.pricingAxesMode).toBe('FAT_ONLY')
    expect(centerCfg.pricingAxesMode).toBe('FAT_SNF')
  })

  it('4. Nullable shift (shift=null closed hours) disables OpenSessionModal without defaulting to MORNING', () => {
    testState.serverTimeContext = {
      serverTime: '2026-12-14T07:30:00.000Z', // 13:00 IST -> CLOSED gap!
      timezone: 'Asia/Kolkata',
      businessDate: '2026-12-14',
      shift: null,
      isCollectionOpen: false,
      morningShiftStartHour: 5,
      morningShiftEndHour: 12,
      eveningShiftStartHour: 16,
      eveningShiftEndHour: 23,
      nextShift: 'EVENING',
      nextWindowLabel: 'Evening shift opens at 16:00',
    } as any
    testState.activeSession = null

    render(
      <OpenSessionModal isOpen={true} onClose={vi.fn()} />
    )
    expect(screen.getByText(/Collection Window Currently Closed/i)).toBeTruthy()
    const openBtn = screen.getByRole('button', { name: /Open Shift Session/i }) as HTMLButtonElement
    expect(openBtn.disabled).toBe(true)
  })
})
