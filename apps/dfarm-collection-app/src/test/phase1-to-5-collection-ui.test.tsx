// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { resolveShiftInTimeZone, getShiftScheduleContext } from '@dfarm/shared-types'

const mockState = vi.hoisted(() => ({
  operator: {
    id: 'op-1',
    fullName: 'Ramesh Operator',
    mobileNumber: '+919876543210',
    role: 'COLLECTION_OPERATOR',
    dairyId: 'dairy-1',
    dairyName: 'Sahyadri Dairy',
    dairyCode: 'SAH-01',
    centerId: 'center-1',
    centerName: 'Main Center',
    centerCode: 'CTR-1',
    deviceId: 'KIOSK_MAIN',
    timezone: 'Asia/Kolkata',
    permissions: ['collections:intake', 'customers:read', 'ledger:read', 'feed:sale', 'devices:read'],
  } as any,
  isNetworkOnline: true,
  activeSession: {
    id: 'sess-1',
    sessionCode: 'SH-20261214-M-KIOS',
    dairyId: 'dairy-1',
    centerId: 'center-1',
    date: '2026-12-14',
    businessDate: '2026-12-14',
    timezone: 'Asia/Kolkata',
    shift: 'MORNING',
    status: 'OPEN',
    openedAt: '2026-12-14T00:00:00.000Z',
    openingOperatorName: 'Ramesh Operator',
    deviceId: 'KIOSK_MAIN',
    deviceName: 'Counter Kiosk',
    totals: {
      totalLiters: 42.5,
      cowLiters: 30,
      buffaloLiters: 12.5,
      transactionCount: 4,
      totalAmount: 2150,
      averageFat: 4.3,
      averageSnf: 8.6,
    },
  } as any,
  serverTimeContext: {
    serverTime: '2026-12-14T03:00:00.000Z',
    timezone: 'Asia/Kolkata',
    businessDate: '2026-12-14',
    shift: 'MORNING' as 'MORNING' | 'EVENING' | null,
    isCollectionOpen: true,
    morningShiftStartHour: 5,
    morningShiftEndHour: 12,
    eveningShiftStartHour: 16,
    eveningShiftEndHour: 23,
    nextShift: 'EVENING' as const,
    nextWindowLabel: 'Evening shift opens at 16:00',
  },
  measurements: {
    milkCategory: 'COW',
    weightLiters: 10,
    fat: 4.0,
    snf: 8.5,
    clrDensity: null as number | null,
    temperatureCelsius: null,
    scaleConnected: false,
    scaleStable: true,
    analyzerConnected: false,
    opticalLactometerOk: false,
    readingsValid: true,
    validationErrors: [] as string[],
  },
  measurementProvenance: {
    weightSource: 'MANUAL',
    fatSource: 'MANUAL',
    snfSource: 'MANUAL',
    clrSource: 'MANUAL',
    manualOverride: false,
    overrideReason: null as string | null,
  },
  customersList: [
    {
      id: 'cust-1',
      customerCode: 'F-101',
      farmerCode: 'F-101',
      fullName: 'Suresh Jadhav',
      mobileNumber: '+919811223344',
      village: 'Anand',
      preferredCategory: 'COW',
      dairyId: 'dairy-1',
      centerId: 'center-1',
      status: 'ACTIVE',
      balanceDue: 500,
    },
  ] as any[],
  syncCustomerBalanceLocal: vi.fn(),
  openOverlay: vi.fn(),
}))

const mockLedgerApi = vi.hoisted(() => ({
  getCustomerSummary: vi.fn(async (customerId: string) => ({
    customerId,
    currentBalance: 500,
    totalMilkEarnings: 1200,
    totalDeductions: 0,
    totalAdvances: 200,
    totalPayouts: 500,
    totalFeedDebits: 0,
    totalDairyMilkDebits: 0,
  })),
  getCustomerEntries: vi.fn(async () => [
    {
      id: 'le-1',
      transactionDate: '2026-12-14T01:00:00.000Z',
      type: 'CREDIT',
      entryType: 'CREDIT',
      direction: 'CREDIT',
      transactionType: 'MILK_COLLECTION_CREDIT',
      amount: 500,
      creditAmount: 500,
      debitAmount: 0,
      runningBalance: 500,
      description: 'Morning Milk Collection 10.0 L',
    },
  ]),
}))

const mockFeedApi = vi.hoisted(() => ({
  listProducts: vi.fn(async () => [
    {
      id: 'prod-1',
      dairyId: 'dairy-1',
      code: 'KMD-50',
      name: 'Kamdhenu Gold 50kg',
      unit: 'BAG',
      pricePerUnit: 850,
      sellingPrice: 850,
      status: 'ACTIVE',
      currentStock: 10,
      availableStock: 10,
      minimumStockLevel: 2,
    },
  ]),
  listSales: vi.fn(async () => []),
  recordSale: vi.fn(async (payload: any) => ({
    id: 'fs-1',
    saleId: 'FS-001',
    saleNumber: 'FS-001',
    dairyId: 'dairy-1',
    customerId: payload.customerId,
    customerName: 'Suresh Jadhav',
    customerCode: 'F-101',
    productId: payload.productId,
    productName: 'Kamdhenu Gold 50kg',
    unit: 'BAG',
    quantity: payload.quantity,
    unitPrice: 850,
    totalAmount: Number((payload.quantity * 850).toFixed(2)),
    paymentMode: payload.paymentMode,
    purchaseDate: '2026-12-14',
    balanceAfter: 500 - Number((payload.quantity * 850).toFixed(2)),
    remainingStock: 10 - payload.quantity,
    ledgerReference: 'ltx-999',
  })),
}))

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    operator: mockState.operator,
    isAuthenticated: true,
    isLoading: false,
    logout: vi.fn(),
  }),
}))

vi.mock('@/context/HardwareContext', () => ({
  useHardware: () => ({
    measurements: mockState.measurements,
    measurementProvenance: mockState.measurementProvenance,
    setMeasurementProvenance: vi.fn(),
    updateMeasurements: vi.fn(),
    tareScale: vi.fn(),
    snfFormula: {
      id: 'snf-1',
      organizationId: 'dairy-1',
      formulaName: 'IS 10083 Standard',
      clrDivisor: 4.0,
      fatCoefficient: 0.21,
      constantOffset: 0.36,
      referenceTempC: 27,
      tempCorrectionPerC: 0.2,
      enableTempCorrection: true,
      minValidClr: 15,
      maxValidClr: 45,
      versionNumber: 3,
      isActive: true,
    },
    measurementConfig: {
      id: 'mc-1',
      organizationId: 'dairy-1',
      centerId: 'center-1',
      versionNumber: 2,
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
      fatMin: 2.0,
      fatMax: 15.0,
      snfMin: 6.0,
      snfMax: 12.0,
      degreeMin: 15,
      degreeMax: 45,
    },
    collectionWorkflowState: 'IDLE',
    activeAttempt: null,
    activeDairyDebitCard: null,
    clearDairyDebitMode: vi.fn(),
    activeSession: mockState.activeSession,
    isNetworkOnline: mockState.isNetworkOnline,
    offlineQueueCount: 0,
    amcEntitlement: null,
    serverTimeContext: mockState.serverTimeContext,
    customersList: mockState.customersList,
    customersMap: new Map(mockState.customersList.map((c: any) => [c.id, c])),
    manualCustomer: null,
    setManualCustomer: vi.fn(),
    hasIdentityConflict: false,
    faceState: { matchedCustomer: null, status: 'IDLE', modelLoaded: false },
    rfidState: { matchedCustomer: null, status: 'IDLE' },
    rfidErrorReason: null,
    rfidErrorMessage: null,
    enrolledTemplates: [],
    updateFaceState: vi.fn(),
    selectManualCustomer: vi.fn(),
    resetFaceState: vi.fn(),
    resetRfidState: vi.fn(),
    scanRfidDetailed: vi.fn(),
    resetIntakeCycle: vi.fn(),
    commitCollectionAttempt: vi.fn(),
    refreshOfflineCount: vi.fn(async () => {}),
    printReceipt: vi.fn(async () => true),
    triggerSync: vi.fn(async () => {}),
    isRecognitionLocked: false,
    isWaitingForFaceClear: false,
    handleFacePresence: vi.fn(),
    rateCharts: { COW: null, BUFFALO: null },
    dairySalesRates: { COW: null, BUFFALO: null },
    directorySyncMeta: null,
    rateSyncStatus: { synced: true, lastSyncedAt: null, lastError: null },
    dairyRateChartsStatus: [],
    rateGovernanceMeta: null,
    storageQuota: null,
    devices: [
      {
        id: 'dev-1',
        name: 'Digital Weighing Scale',
        category: 'DIGITAL_SCALE',
        connectionType: 'WEB_SERIAL',
        status: 'DISCONNECTED',
        portOrEndpoint: 'Not Connected',
        lastPing: '',
      },
    ],
    refreshSession: vi.fn(async () => {}),
    refreshRateCharts: vi.fn(async () => {}),
    refreshCustomersAndTemplates: vi.fn(async () => {}),
    refreshDevices: vi.fn(async () => {}),
    syncCustomerBalanceLocal: mockState.syncCustomerBalanceLocal,
  }),
}))

vi.mock('@/components/layout/CollectionAppShell', () => ({
  useKioskOverlay: () => ({
    activeOverlay: null,
    openOverlay: mockState.openOverlay,
    closeOverlay: vi.fn(),
  }),
}))

vi.mock('@/api/client', async () => {
  const actual = await vi.importActual<any>('@/api/client')
  return {
    ...actual,
    ledgerApi: mockLedgerApi,
    feedApi: mockFeedApi,
    customersApi: {
      ...actual.customersApi,
      list: vi.fn(async () => mockState.customersList),
    },
    sessionsApi: {
      ...actual.sessionsApi,
      getAll: vi.fn(async () => []),
    },
    measurementConfigApi: {
      getDiagnostics: vi.fn(async () => ({
        activeConfig: {
          id: 'mc-1',
          organizationId: 'dairy-1',
          versionNumber: 2,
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
          fatMin: 2,
          fatMax: 15,
          snfMin: 6,
          snfMax: 12,
          degreeMin: 15,
          degreeMax: 45,
        },
        source: 'ACTIVE_TENANT_CONFIG',
      })),
    },
  }
})

import { MeasurementPanel } from '@/components/workspace/MeasurementPanel'
import { CustomerDossierCard } from '@/components/workspace/CustomerDossierCard'
import { SettingsView } from '@/pages/settings/SettingsView'
import { SessionManagement } from '@/pages/sessions/SessionManagement'
import { CollectionHeader } from '@/components/layout/CollectionHeader'
import { MobileBottomNav } from '@/components/layout/MobileBottomNav'
import { CustomerLedgerFeedView } from '@/pages/ledger-feed/CustomerLedgerFeedView'
import { CollectionWorkspace } from '@/pages/collection/CollectionWorkspace'

function renderWithQueryAndRouter(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  )
}

describe('Phase 1-6 Collection App Clean UI, Config Tab, Shift Windows, Navigation & Ledger/Feed', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockState.isNetworkOnline = true
    mockState.operator.role = 'COLLECTION_OPERATOR'
    mockState.operator.permissions = ['collections:intake', 'customers:read', 'ledger:read', 'feed:sale', 'devices:read']
    mockState.measurements.readingsValid = true
    mockState.measurements.validationErrors = []
    mockState.activeSession = {
      id: 'sess-1',
      sessionCode: 'SH-20261214-M-KIOS',
      dairyId: 'dairy-1',
      centerId: 'center-1',
      date: '2026-12-14',
      businessDate: '2026-12-14',
      timezone: 'Asia/Kolkata',
      shift: 'MORNING',
      status: 'OPEN',
      openedAt: '2026-12-14T00:00:00.000Z',
      openingOperatorName: 'Ramesh Operator',
      deviceId: 'KIOSK_MAIN',
      deviceName: 'Counter Kiosk',
      totals: {
        totalLiters: 42.5,
        cowLiters: 30,
        buffaloLiters: 12.5,
        transactionCount: 4,
        totalAmount: 2150,
        averageFat: 4.3,
        averageSnf: 8.6,
      },
    }
    mockState.serverTimeContext = {
      serverTime: '2026-12-14T03:00:00.000Z',
      timezone: 'Asia/Kolkata',
      businessDate: '2026-12-14',
      shift: 'MORNING',
      isCollectionOpen: true,
      morningShiftStartHour: 5,
      morningShiftEndHour: 12,
      eveningShiftStartHour: 16,
      eveningShiftEndHour: 23,
      nextShift: 'EVENING',
      nextWindowLabel: 'Evening shift opens at 16:00',
    }
  })

  afterEach(() => {
    cleanup()
  })

  it('Phase 1: MeasurementPanel hides technical advisory/SNF/temp details and shows concise warning only on invalid reading', () => {
    const view1 = render(<MeasurementPanel />)
    expect(screen.queryByText(/Intake Validation Advisory/i)).toBeNull()
    expect(screen.queryByText(/SNF Formula/i)).toBeNull()
    expect(screen.queryByText(/Scale Not Connected/i)).toBeNull()
    expect(screen.queryByText(/Milk analyzer not connected/i)).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    view1.unmount()

    // Invalid reading displays concise plain warning
    mockState.measurements.readingsValid = false
    mockState.measurements.validationErrors = ['Fat out of bounds (2% - 15%)']
    render(<MeasurementPanel />)
    expect(screen.getByRole('alert').textContent).toContain('Fat out of bounds')
    expect(screen.queryByText(/Intake Validation Advisory/i)).toBeNull()
  })

  it('Phase 1: CustomerDossierCard disappears completely when no customer is selected, and shows large name/balance when identified', () => {
    const emptyView = render(<CustomerDossierCard customer={null} identificationMethod={null} />)
    expect(emptyView.container.firstChild).toBeNull()
    expect(screen.queryByText(/No Patron Identified/i)).toBeNull()
    emptyView.unmount()

    render(
      <CustomerDossierCard customer={mockState.customersList[0]} identificationMethod="MANUAL_ENTRY" />
    )
    expect(screen.getByText('Suresh Jadhav')).toBeTruthy()
    expect(screen.getByText('F-101')).toBeTruthy()
    expect(screen.getByText(/500\.00/)).toBeTruthy()
  })

  it('Phase 2: SettingsView exposes Configuration tab for authorized staff and hides it for ordinary customers', async () => {
    renderWithQueryAndRouter(<SettingsView />)
    const cfgTab = screen.getByRole('tab', { name: /Configuration/i })
    fireEvent.click(cfgTab)

    expect(screen.getByText(/SNF Derivation & Temperature Correction/i)).toBeTruthy()
    expect(screen.getByText(/IS 10083 Standard/i)).toBeTruthy()
    expect(screen.getByText(/05:00 – 12:00/)).toBeTruthy()
    expect(screen.getByText(/16:00 – 23:00/)).toBeTruthy()
    expect(screen.getByText(/Hardware Connection Diagnostics/i)).toBeTruthy()

    cleanup()

    // Ordinary customer role cannot access technical Configuration tab
    mockState.operator.role = 'FARMER_CUSTOMER'
    mockState.operator.permissions = ['passbook:view_own']
    renderWithQueryAndRouter(<SettingsView />)
    expect(screen.queryByRole('tab', { name: /Configuration/i })).toBeNull()
  })

  it('Phase 3 & 6: Verifies exact shared shift schedule boundaries & removes manual shift controls in SessionManagement', () => {
    expect(resolveShiftInTimeZone('2026-12-13T23:29:00.000Z', 'Asia/Kolkata')).toBeNull() // 04:59
    expect(resolveShiftInTimeZone('2026-12-13T23:30:00.000Z', 'Asia/Kolkata')).toBe('MORNING') // 05:00
    expect(resolveShiftInTimeZone('2026-12-14T06:29:59.000Z', 'Asia/Kolkata')).toBe('MORNING') // 11:59
    expect(resolveShiftInTimeZone('2026-12-14T06:30:00.000Z', 'Asia/Kolkata')).toBeNull() // 12:00
    expect(resolveShiftInTimeZone('2026-12-14T10:29:59.000Z', 'Asia/Kolkata')).toBeNull() // 15:59
    expect(resolveShiftInTimeZone('2026-12-14T10:30:00.000Z', 'Asia/Kolkata')).toBe('EVENING') // 16:00
    expect(resolveShiftInTimeZone('2026-12-14T17:29:59.000Z', 'Asia/Kolkata')).toBe('EVENING') // 22:59
    expect(resolveShiftInTimeZone('2026-12-14T17:30:00.000Z', 'Asia/Kolkata')).toBeNull() // 23:00
    expect(resolveShiftInTimeZone('2026-12-14T23:30:00.000Z', 'Asia/Kolkata')).toBe('MORNING') // Next 05:00
    const nextCtx = getShiftScheduleContext('2026-12-14T08:00:00.000Z', 'Asia/Kolkata') // 13:30 IST
    expect(nextCtx.shift).toBeNull()
    expect(nextCtx.nextWindowLabel).toBe('Evening shift opens at 16:00')

    // SessionManagement during closed hours shows clean next-window notice & ZERO manual buttons
    mockState.activeSession = null
    mockState.serverTimeContext = {
      ...mockState.serverTimeContext,
      shift: null,
      isCollectionOpen: false,
      nextShift: 'EVENING',
      nextWindowLabel: 'Evening shift opens at 16:00',
    }
    renderWithQueryAndRouter(<SessionManagement />)
    expect(screen.getByText(/Collection Closed Outside Shift Hours/i)).toBeTruthy()
    expect(screen.getByText(/Evening shift opens at 16:00/i)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Open Shift Session/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Conclude Shift/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Reopen Shift/i })).toBeNull()
  })

  it('Phase 4 & 5: Navigation includes Customer Ledger & Feed, displays balance/entries, records online LEDGER_DEBIT sale, and blocks offline sales', async () => {
    // Desktop header & mobile bottom nav More menu check
    const navView = renderWithQueryAndRouter(
      <>
        <CollectionHeader />
        <MobileBottomNav />
      </>
    )
    const desktopNav = within(screen.getByRole('navigation', { name: 'Kiosk modules' }))
    expect(desktopNav.getByRole('button', { name: /Customer Ledger & Feed/i })).toBeTruthy()
    expect(desktopNav.getByRole('button', { name: /Directory/i })).toBeTruthy()
    expect(desktopNav.getByRole('button', { name: /Shifts/i })).toBeTruthy()
    expect(desktopNav.getByRole('button', { name: /Hardware/i })).toBeTruthy()
    expect(desktopNav.getByRole('button', { name: /Queue/i })).toBeTruthy()
    expect(desktopNav.getByRole('button', { name: /Settings/i })).toBeTruthy()

    const moreBtn = screen.getByRole('button', { name: /More/i })
    fireEvent.click(moreBtn)
    expect(screen.getAllByText('Customer Ledger & Feed').length).toBeGreaterThanOrEqual(1)
    navView.unmount()

    // Render CustomerLedgerFeedView and select customer F-101
    renderWithQueryAndRouter(<CustomerLedgerFeedView />)
    fireEvent.click(screen.getByText('Suresh Jadhav'))

    await waitFor(() => {
      expect(mockLedgerApi.getCustomerSummary).toHaveBeenCalledWith('cust-1')
      expect(mockFeedApi.listProducts).toHaveBeenCalled()
    })

    // Quantity = 2 bags @ Rs 850 = Rs 1700; projected balance = 500 - 1700 = -1200
    const qtyInput = (await screen.findByLabelText(/Quantity \(BAG\)/i)) as HTMLInputElement
    fireEvent.change(qtyInput, { target: { value: '2' } })
    expect(screen.getByText(/Confirm Feed Sale \(₹1,700\.00\)/i)).toBeTruthy()

    fireEvent.submit(qtyInput.closest('form')!)

    await waitFor(() => {
      expect(mockFeedApi.recordSale).toHaveBeenCalledWith(
        expect.objectContaining({
          customerId: 'cust-1',
          productId: 'prod-1',
          quantity: 2,
          paymentMode: 'LEDGER_DEBIT',
        })
      )
    })

    await waitFor(() => {
      expect(screen.getByText(/Feed Sale Recorded \(FS-001\)/i)).toBeTruthy()
      expect(mockState.syncCustomerBalanceLocal).toHaveBeenCalledWith('cust-1', -1200)
    })

    // Offline guard disables feed sales & shows clear warning
    cleanup()
    mockState.isNetworkOnline = false
    renderWithQueryAndRouter(<CustomerLedgerFeedView />)
    fireEvent.click(screen.getByText('Suresh Jadhav'))
    expect(screen.getByText(/Offline Mode: New feed sales are disabled while offline/i)).toBeTruthy()
    const offlineSubmitBtn = screen.getByRole('button', { name: /Confirm Feed Sale/i }) as HTMLButtonElement
    expect(offlineSubmitBtn.disabled).toBe(true)
  })

  it('CollectionWorkspace omits Recent Intake Journal, Shift Intake, General, and session sync/stale clutter', () => {
    mockState.activeSession = null
    mockState.serverTimeContext = {
      ...mockState.serverTimeContext,
      shift: 'MORNING',
      isCollectionOpen: true,
    }
    renderWithQueryAndRouter(<CollectionWorkspace />)

    expect(screen.queryByText(/Recent Intake Journal/i)).toBeNull()
    expect(screen.queryByText(/^Shift Intake$/i)).toBeNull()
    expect(screen.queryByText(/^General$/i)).toBeNull()
    expect(screen.queryByText(/Shift Session Syncing Automatically/i)).toBeNull()
    expect(screen.queryByText(/Synchronizing current shift session automatically/i)).toBeNull()
    expect(screen.queryByText(/must be closed before continuing/i)).toBeNull()
    expect(screen.queryByText(/Background update deferred/i)).toBeNull()
  })
})
