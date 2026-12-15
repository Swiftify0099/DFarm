// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

const mockServerTimeState = {
  value: {
    serverTime: '2026-12-14T08:00:00.000Z',
    timezone: 'Asia/Kolkata',
    businessDate: '2026-12-14',
    shift: null as 'MORNING' | 'EVENING' | null,
    isCollectionOpen: false,
    morningShiftStartHour: 5,
    morningShiftEndHour: 12,
    eveningShiftStartHour: 16,
    eveningShiftEndHour: 23,
    nextShift: 'EVENING' as const,
    nextWindowLabel: 'Evening shift opens at 16:00',
  },
}

const hardwareState = {
  activeSession: null as any,
  sessionError: null as string | null,
}

vi.mock('@/context/HardwareContext', () => ({
  useHardware: () => ({
    activeSession: hardwareState.activeSession,
    staleOpenSession: null,
    sessionError: hardwareState.sessionError,
    measurements: {
      milkCategory: 'COW',
      fat: 4.0,
      snf: 8.5,
      clrDensity: null,
      temperatureCelsius: null,
      weightLiters: 10,
      analyzerConnected: true,
      scaleConnected: true,
      scaleStable: true,
      opticalLactometerOk: false,
      readingsValid: true,
      validationErrors: [],
    },
    measurementConfig: {
      id: 'mc-1',
      organizationId: 'dairy-1',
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
      morningShiftStartHour: 5,
      morningShiftEndHour: 12,
      eveningShiftStartHour: 16,
      eveningShiftEndHour: 23,
    },
    measurementProvenance: {
      weightSource: 'MACHINE',
      fatSource: 'MACHINE',
      snfSource: 'MACHINE',
      clrSource: 'MANUAL',
      manualOverride: false,
    },
    updateMeasurements: vi.fn(),
    isNetworkOnline: true,
    refreshSession: vi.fn(async () => {}),
    openSession: vi.fn(),
    closeSession: vi.fn(),
    reopenSession: vi.fn(),
    refreshOfflineCount: vi.fn(),
    resetIntakeCycle: vi.fn(),
    printReceipt: vi.fn(),
    commitCollectionAttempt: vi.fn(),
    rateCharts: { COW: null, BUFFALO: null },
    dairySalesRates: { COW: null, BUFFALO: null },
    activeDairyDebitCard: null,
    clearDairyDebitMode: vi.fn(),
    amcEntitlement: null,
    serverTimeContext: mockServerTimeState.value,
    rateSyncStatus: { synced: false, lastSyncedAt: null, lastError: null },
    refreshRateCharts: vi.fn(async () => {}),
    storageQuota: null,
    triggerSync: vi.fn(),
  }),
}))

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    operator: {
      id: 'op-1',
      fullName: 'Test Operator',
      role: 'COLLECTION_OPERATOR',
      dairyId: 'dairy-1',
      centerId: 'center-1',
      deviceId: 'KIOSK_MAIN',
    },
  }),
}))

import { TransactionSummaryPanel } from '@/components/workspace/TransactionSummaryPanel'

describe('Collection App: Automatic Shift Lifecycle & Rollover UI', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    hardwareState.activeSession = null
    hardwareState.sessionError = null
  })

  afterEach(() => {
    cleanup()
  })

  it('removes manual shift controls and displays closed-hours notice outside scheduled windows', () => {
    mockServerTimeState.value = {
      ...mockServerTimeState.value,
      shift: null,
      isCollectionOpen: false,
      nextShift: 'EVENING',
      nextWindowLabel: 'Evening shift opens at 16:00',
    }

    render(
      <TransactionSummaryPanel
        customer={null}
        identificationMethod={null}
        onTransactionSaved={vi.fn()}
      />
    )

    expect(screen.getByText(/Collection Closed Outside Shift Hours/i)).toBeTruthy()
    expect(screen.getAllByText(/Evening shift opens at 16:00/i).length).toBeGreaterThanOrEqual(1)

    // Routine manual controls must NOT exist
    expect(screen.queryByRole('button', { name: /Close Previous Shift/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Open Shift Session Now/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Choose Shift \/ Date/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Reopen Shift/i })).toBeNull()
  })

  it('keeps collection screen clean without manual shift controls or sync banners when inside an active shift window', () => {
    mockServerTimeState.value = {
      ...mockServerTimeState.value,
      shift: 'MORNING',
      isCollectionOpen: true,
      nextShift: 'EVENING',
      nextWindowLabel: 'Evening shift opens at 16:00',
    }

    render(
      <TransactionSummaryPanel
        customer={null}
        identificationMethod={null}
        onTransactionSaved={vi.fn()}
      />
    )

    expect(screen.queryByText(/Shift Session Syncing Automatically/i)).toBeNull()
    expect(screen.queryByText(/Synchronizing current shift session automatically/i)).toBeNull()
    expect(screen.queryByText(/must be closed before continuing/i)).toBeNull()
    expect(screen.queryByRole('button', { name: /Close Previous Shift/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Open Shift Session Now/i })).toBeNull()
  })
})
