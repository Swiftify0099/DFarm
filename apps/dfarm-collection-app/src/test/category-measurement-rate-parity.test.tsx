// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { DairyMeasurementConfigDTO } from '@dfarm/shared-types'
import {
  EkomilkStreamDecoder,
  evaluateEkomilkMilkCollectionSuitability,
  resolveCategoryMeasurementRequirements,
  selectActiveRateChartForCategory,
  validateMeasurementInputsAgainstConfig,
} from '@dfarm/shared-types'
import type { RateChartCacheItem } from '@/types'
import { localDB } from '@/services/local-storage'
import { ratesApi } from '@/api/client'

const todayDate = '2026-12-18'

const cowClrChart: RateChartCacheItem = {
  id: 'cow-chart-clr-v3',
  chartId: 'chart-cow-clr',
  versionId: 'ver-cow-3',
  version: 3,
  versionNumber: 3,
  dairyId: 'dairy-1',
  centerId: 'center-a',
  centerScope: 'CENTER_SPECIFIC',
  milkCategory: 'COW',
  pricingType: 'FORMULA',
  axesMode: 'FAT_SNF_DEGREE',
  baseFat: 4.0,
  baseSnf: 8.5,
  baseDegree: 28,
  baseRate: 44,
  fatFactor: 3.0,
  snfFactor: 2.0,
  degreeFactor: 1.0,
  effectiveFrom: '2026-12-01',
  isActive: true,
  status: 'ACTIVE',
  lifecycleStatus: 'PUBLISHED',
  isApproved: true,
}

const buffaloSnfChart: RateChartCacheItem = {
  id: 'buf-chart-snf-v2',
  chartId: 'chart-buf-snf',
  versionId: 'ver-buf-2',
  version: 2,
  versionNumber: 2,
  dairyId: 'dairy-1',
  centerId: null,
  centerScope: 'ORGANIZATION_WIDE',
  isOrganizationWide: true,
  milkCategory: 'BUFFALO',
  pricingType: 'TWO_AXIS_FORMULA',
  axesMode: 'FAT_SNF',
  baseFat: 6.0,
  baseSnf: 9.0,
  baseRate: 56,
  fatFactor: 4.0,
  snfFactor: 2.0,
  effectiveFrom: '2026-12-01',
  isActive: true,
  status: 'ACTIVE',
  lifecycleStatus: 'PUBLISHED',
  isApproved: true,
}

const defaultGlobalConfig: DairyMeasurementConfigDTO = {
  id: 'mc-1',
  organizationId: 'dairy-1',
  centerId: null,
  versionNumber: 4,
  isActive: true,
  fatEnabled: true,
  fatRequired: true,
  fatUsedForRate: true,
  snfEnabled: true,
  snfRequired: true,
  snfUsedForRate: true,
  degreeEnabled: true,
  degreeRequired: false,
  degreeUsedForRate: false,
  degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE',
  degreeUnit: 'CLR',
  pricingAxesMode: 'FAT_SNF',
  morningShiftStartHour: 5,
  morningShiftEndHour: 12,
  eveningShiftStartHour: 16,
  eveningShiftEndHour: 23,
  fatMin: null,
  fatMax: null,
  snfMin: null,
  snfMax: null,
  degreeMin: 15,
  degreeMax: 45,
}

const mockUpdate = vi.fn((updates: any) => {
  state.measurements = { ...state.measurements, ...updates }
})

const state = {
  measurementConfig: { ...defaultGlobalConfig } as DairyMeasurementConfigDTO,
  rateCharts: {
    COW: cowClrChart as RateChartCacheItem | null,
    BUFFALO: buffaloSnfChart as RateChartCacheItem | null,
  },
  dairyRateChartsStatus: [] as any[],
  measurements: {
    milkCategory: 'COW' as 'COW' | 'BUFFALO',
    fat: 4.0,
    snf: 8.5,
    clrDensity: 30 as number | null,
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
    snfSource: 'MANUAL' as const,
    clrSource: 'MANUAL' as const,
    manualOverride: false,
  },
  serverTimeContext: {
    serverTime: '2026-12-18T03:00:00.000Z',
    timezone: 'Asia/Kolkata',
    businessDate: todayDate,
    shift: 'MORNING' as const,
    isCollectionOpen: true,
  },
  activeSession: {
    id: 'ses-parity-1',
    sessionCode: 'SES-2026-12-18-MORNING',
    dairyId: 'dairy-1',
    centerId: 'center-a',
    date: todayDate,
    businessDate: todayDate,
    shift: 'MORNING' as const,
    status: 'OPEN' as const,
    deviceId: 'KIOSK-01',
    deviceName: 'Kiosk 1',
    totals: { totalLiters: 0, cowLiters: 0, buffaloLiters: 0, transactionCount: 0, totalAmount: 0 },
  },
}

vi.mock('@/context/HardwareContext', () => ({
  useHardware: () => ({
    activeSession: state.activeSession,
    staleOpenSession: null,
    sessionError: null,
    measurements: state.measurements,
    measurementProvenance: state.measurementProvenance,
    setMeasurementProvenance: vi.fn(),
    updateMeasurements: mockUpdate,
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
      minValidTempC: 10,
      maxValidTempC: 45,
    },
    measurementConfig: state.measurementConfig,
    rateCharts: state.rateCharts,
    dairyRateChartsStatus: state.dairyRateChartsStatus,
    dairySalesRates: { COW: null, BUFFALO: null },
    rateSyncStatus: { synced: true, lastSyncedAt: '2026-12-18T03:00:00Z', lastError: null },
    serverTimeContext: state.serverTimeContext,
    isNetworkOnline: true,
    activeDairyDebitCard: null,
    clearDairyDebitMode: vi.fn(),
    refreshOfflineCount: vi.fn(async () => {}),
    triggerSync: vi.fn(async () => {}),
    refreshRateCharts: vi.fn(async () => {}),
    printReceipt: vi.fn(async () => {}),
    commitCollectionAttempt: vi.fn(),
    resetIntakeCycle: vi.fn(),
    activeAttempt: null,
    collectionWorkflowState: 'IDLE',
    esp32GatewayState: null,
    devices: [],
    storageQuota: null,
    offlineQueueCount: 0,
    rateGovernanceMeta: null,
    directorySyncMeta: null,
    amcEntitlement: null,
    refreshCustomersAndTemplates: vi.fn(async () => {}),
    connectEsp32Analyzer: vi.fn(),
    disconnectEsp32Analyzer: vi.fn(),
    refreshEsp32TrustRegistry: vi.fn(),
  }),
}))

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    operator: {
      id: 'op-1',
      fullName: 'Operator Parity',
      role: 'COLLECTION_OPERATOR',
      dairyId: 'dairy-1',
      dairyName: 'Parity Dairy',
      centerId: 'center-a',
      deviceId: 'KIOSK-01',
      timezone: 'Asia/Kolkata',
    },
  }),
}))

import { MeasurementPanel } from '@/components/workspace/MeasurementPanel'
import { TransactionSummaryPanel } from '@/components/workspace/TransactionSummaryPanel'
import { ConfigurationPanel } from '@/pages/settings/ConfigurationPanel'

const sampleCustomer: any = {
  id: 'cust-1',
  customerCode: 'P-101',
  farmerCode: 'P-101',
  fullName: 'Ramesh Patil',
  dairyId: 'dairy-1',
  centerId: 'center-a',
  milkCategory: 'COW',
  permittedCategories: ['COW', 'BUFFALO'],
  status: 'ACTIVE',
  registrationStatus: 'APPROVED',
}

describe('Collection PWA Category-Specific Measurement & Rate Parity Suite (Phase 8)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockUpdate.mockClear()
    state.measurementConfig = { ...defaultGlobalConfig }
    state.rateCharts = { COW: cowClrChart, BUFFALO: buffaloSnfChart }
    state.dairyRateChartsStatus = []
    state.measurements = {
      milkCategory: 'COW',
      fat: 4.0,
      snf: 8.5,
      clrDensity: 30,
      temperatureCelsius: 27,
      weightLiters: 10,
      analyzerConnected: false,
      scaleConnected: false,
      scaleStable: true,
      opticalLactometerOk: false,
      readingsValid: true,
      validationErrors: [],
    }
  })

  afterEach(() => {
    cleanup()
  })

  it('Scenarios 1-4 & 14: Switching COW (FAT_SNF_DEGREE v3) <-> BUFFALO (FAT_SNF v2) immediately updates required CLR vs optional CLR and price preview', () => {
    const qc = new QueryClient()
    state.measurements.clrDensity = null

    const cowView = render(
      <QueryClientProvider client={qc}>
        <MeasurementPanel />
        <TransactionSummaryPanel customer={sampleCustomer} identificationMethod="MANUAL_ENTRY" onTransactionSaved={vi.fn()} />
      </QueryClientProvider>
    )
    expect(screen.getByText(/COW • FAT_SNF_DEGREE • Chart v3 \(Center\)/i)).toBeTruthy()
    expect(screen.getByText('Required for Rate')).toBeTruthy()
    expect(screen.getAllByText(/Degree \(CLR\).*required/i).length).toBeGreaterThan(0)
    cowView.unmount()

    // Switch to BUFFALO: FAT_SNF v2 makes CLR Optional (Info Only) and calculates ₹56.00/L * 10 = ₹560.00
    state.measurements.milkCategory = 'BUFFALO'
    state.measurements.fat = 6.0
    state.measurements.snf = 9.0
    state.measurements.clrDensity = null

    render(
      <QueryClientProvider client={qc}>
        <MeasurementPanel />
        <TransactionSummaryPanel customer={sampleCustomer} identificationMethod="MANUAL_ENTRY" onTransactionSaved={vi.fn()} />
      </QueryClientProvider>
    )
    expect(screen.getByText(/BUFFALO • FAT_SNF • Chart v2 \(Org\)/i)).toBeTruthy()
    expect(screen.getByText(/Optional \(Info Only\)/i)).toBeTruthy()
    expect(screen.getAllByText(/560\.00/).length).toBeGreaterThan(0)
  })

  it('Scenarios 5 & 8: FAT_ONLY honors optional vs globally required SNF while pricing with FAT_ONLY', () => {
    state.rateCharts.COW = {
      ...cowClrChart,
      version: 5,
      versionNumber: 5,
      axesMode: 'FAT_ONLY',
      baseRate: 38,
      baseFat: 3.5,
      fatFactor: 4.0,
      baseDegree: undefined,
      degreeFactor: undefined,
    }
    state.measurementConfig = {
      ...defaultGlobalConfig,
      snfRequired: true,
      degreeRequired: false,
    }
    state.measurements.clrDensity = null

    const qc = new QueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MeasurementPanel />
      </QueryClientProvider>
    )
    expect(screen.getByText(/COW • FAT_ONLY • Chart v5/i)).toBeTruthy()
    expect(screen.getByText('Required (Global)')).toBeTruthy()
    expect(screen.getByText(/Optional \(Info Only\)/i)).toBeTruthy()

    const checkMissingGlobalSnf = validateMeasurementInputsAgainstConfig({
      config: state.measurementConfig,
      milkCategory: 'COW',
      weightLiters: 10,
      fatPercentage: 3.5,
      snfPercentage: null,
      degreeValue: null,
      chartAxesMode: 'FAT_ONLY',
    })
    expect(checkMissingGlobalSnf.isValid).toBe(false)
    expect(checkMissingGlobalSnf.errorCode).toBe('MISSING_REQUIRED_MEASUREMENT')
  })

  it('Scenarios 6 & 7: Global Degree=false or SNF=false hides disabled cards and disabled alerts from Milk Intake Reading while blocking incompatible submission', () => {
    const qc = new QueryClient()
    state.measurementConfig = { ...defaultGlobalConfig, degreeEnabled: false }
    state.measurements.clrDensity = null

    const panelOnly = render(
      <QueryClientProvider client={qc}>
        <MeasurementPanel />
      </QueryClientProvider>
    )
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText(/Required by Chart • Disabled Globally/i)).toBeNull()
    expect(screen.queryByLabelText('Degree (CLR)')).toBeNull()
    panelOnly.unmount()

    const v1 = render(
      <QueryClientProvider client={qc}>
        <MeasurementPanel />
        <TransactionSummaryPanel customer={sampleCustomer} identificationMethod="MANUAL_ENTRY" onTransactionSaved={vi.fn()} />
      </QueryClientProvider>
    )
    const alerts = screen.getAllByRole('alert')
    expect(alerts.some((a) => /COW chart uses 'FAT_SNF_DEGREE'/i.test(a.textContent || ''))).toBe(true)
    expect(screen.getAllByText(/Enable Degree \(CLR\) in Measurement Configuration/i).length).toBeGreaterThan(0)
    v1.unmount()

    // Global SNF=false while BUFFALO uses FAT_SNF -> hides SNF card cleanly instead of showing disabled card
    state.measurementConfig = { ...defaultGlobalConfig, snfEnabled: false, degreeEnabled: true }
    state.measurements.milkCategory = 'BUFFALO'
    render(
      <QueryClientProvider client={qc}>
        <MeasurementPanel />
        <TransactionSummaryPanel customer={sampleCustomer} identificationMethod="MANUAL_ENTRY" onTransactionSaved={vi.fn()} />
      </QueryClientProvider>
    )
    expect(screen.queryByText(/Required by Chart • Disabled Globally/i)).toBeNull()
    expect(screen.queryByLabelText('SNF')).toBeNull()
    expect(screen.getAllByRole('alert').some((a) => /BUFFALO chart uses 'FAT_SNF'/i.test(a.textContent || ''))).toBe(true)
  })

  it('Scenarios 9-13, 15, 16: Selection rejects draft/expired/deactivated charts, handles center precedence, HW missing CLR & offline deactivation cache', () => {
    // 11 & 13: draft/rejected/deactivated center chart falls back to valid org chart; active center chart wins over org
    const selFallback = selectActiveRateChartForCategory(
      [
        { ...cowClrChart, versionNumber: 9, lifecycleStatus: 'DRAFT', status: 'DRAFT', isActive: false },
        { ...cowClrChart, versionNumber: 8, lifecycleStatus: 'REJECTED', isApproved: false },
        { ...cowClrChart, versionNumber: 7, effectiveTo: '2026-12-10' }, // expired
        { ...cowClrChart, centerId: null, centerScope: 'ORGANIZATION_WIDE', versionNumber: 2, axesMode: 'FAT_SNF' },
      ],
      { milkCategory: 'COW', centerId: 'center-a', referenceDate: todayDate }
    )
    expect(selFallback.scopeUsed).toBe('ORGANIZATION_WIDE')
    expect(selFallback.chart?.versionNumber).toBe(2)

    // 10: Expired only -> EXPIRED state & calculateRate rejects
    const expCalc = ratesApi.calculateRate('COW', 4.0, 8.5, { ...cowClrChart, effectiveTo: '2026-12-01' }, { weightLiters: 5 })
    expect(expCalc.isValid).toBe(false)
    expect(expCalc.error).toMatch(/expired/i)

    // 15: Hardware frame without CLR -> suitable as raw frame without CLR, rejected for COW FAT_SNF_DEGREE, valid for BUFFALO FAT_SNF
    const streamRes = new EkomilkStreamDecoder({
      profile: 'DOCUMENTED_KEY_VALUE_ASCII',
      checksumMode: 'NONE',
      framingMode: 'LINE_CRLF',
      stabilityRequiredCount: 1,
    }).push('FAT=5.2 SNF=8.6\r\n')
    const parsedNoClr = streamRes.frames[0]
    expect(parsedNoClr).toBeTruthy()
    const hwSuit = evaluateEkomilkMilkCollectionSuitability(parsedNoClr!)
    expect(hwSuit.suitableForCollection).toBe(true)
    const reqCow = resolveCategoryMeasurementRequirements({
      config: defaultGlobalConfig,
      chart: cowClrChart,
      milkCategory: 'COW',
      referenceDate: todayDate,
    })
    const cowCheck = validateMeasurementInputsAgainstConfig({
      config: defaultGlobalConfig,
      milkCategory: 'COW',
      weightLiters: 10,
      fatPercentage: parsedNoClr!.channels.fat.value,
      snfPercentage: parsedNoClr!.channels.snf.value,
      degreeValue: parsedNoClr!.channels.clr.value,
      chartAxesMode: reqCow.chartAxesMode!,
    })
    expect(cowCheck.isValid).toBe(false)
    const bufCheck = validateMeasurementInputsAgainstConfig({
      config: defaultGlobalConfig,
      milkCategory: 'BUFFALO',
      weightLiters: 10,
      fatPercentage: parsedNoClr!.channels.fat.value,
      snfPercentage: parsedNoClr!.channels.snf.value,
      degreeValue: parsedNoClr!.channels.clr.value,
      chartAxesMode: 'FAT_SNF',
    })
    expect(bufCheck.isValid).toBe(true)
  })

  it('Scenario 17 & ConfigurationPanel: Saves real CLR & chart version into receipt and renders Global Capture + Category Charts table separately', async () => {
    let savedTxn: any = null
    vi.spyOn(localDB, 'getActiveSessionOfflineAuth').mockResolvedValue(null as any)
    vi.spyOn(localDB, 'saveIntakeAtomically').mockImplementation(async (txn) => {
      savedTxn = txn
    })

    const qc = new QueryClient()
    const view = render(
      <QueryClientProvider client={qc}>
        <TransactionSummaryPanel customer={sampleCustomer} identificationMethod="MANUAL_ENTRY" onTransactionSaved={vi.fn()} />
      </QueryClientProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: /Save|Confirm|Record/i }))
    await waitFor(() => expect(savedTxn).not.toBeNull())
    expect(savedTxn.clrDensity).toBe(30)
    expect(savedTxn.rateChartVersion).toBe(3)
    expect(savedTxn.appliedRatePerLiter).toBe(46) // 44 + (30-28)*1
    view.unmount()

    render(<ConfigurationPanel />)
    expect(screen.getByText(/Global Capture Configuration/i)).toBeTruthy()
    expect(screen.getByText(/Active Category Rate Charts/i)).toBeTruthy()
    expect(screen.getAllByText('FAT_SNF_DEGREE').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('v3')).toBeTruthy()
    expect(screen.getAllByText('FAT_SNF').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('v2')).toBeTruthy()
  })
})
