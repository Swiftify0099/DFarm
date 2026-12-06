// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { TransactionSummaryPanel } from '@/components/workspace/TransactionSummaryPanel'

const mockCloseSession = vi.fn().mockResolvedValue({ success: true })

let hardwareMock: any

vi.mock('@/context/HardwareContext', () => ({
  useHardware: () => hardwareMock,
}))

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'op-1',
      name: 'Kiosk Operator',
      dairyId: 'dairy-1',
      centerId: 'ctr-1',
    },
    shiftSession: null,
    refreshShiftSession: vi.fn(),
  }),
}))

describe('Collection App: Stale Open Shift Session Close Workflow', () => {
  beforeEach(() => {
    mockCloseSession.mockClear()
    hardwareMock = {
      selectedCustomer: null,
      measurements: {
        weightLiters: 0,
        fat: 0,
        snf: 0,
        clrDensity: null,
        temperatureC: null,
      },
      milkCategory: 'COW',
      currentRate: 0,
      currentAmount: 0,
      activeRateChart: null,
      activeMilkRate: null,
      rateCharts: { COW: null, BUFFALO: null },
      rateSyncStatus: { syncPending: false, lastError: null, lastSyncedAt: null },
      isSaving: false,
      isSyncing: false,
      measurementConfig: {
        pricingAxesMode: 'FAT_SNF',
        fatEnabled: true,
        snfEnabled: true,
        degreeEnabled: false,
      },
      measurementConfigError: null,
      activeSession: null,
      isShiftClosed: true,
      effectiveBusinessDate: '2026-12-06',
      effectiveShift: 'MORNING',
      staleOpenSession: {
        staleSessionId: 'stale-uuid-123',
        staleSessionCode: 'SH-20261205-E-TEST',
        staleBusinessDate: '2026-12-05',
        staleShift: 'EVENING',
      },
      closeSession: mockCloseSession,
      refreshSession: vi.fn().mockResolvedValue(undefined),
      sessionError: 'Previous open shift session SH-20261205-E-TEST must be closed first.',
      currentRateMeta: null,
      rateError: null,
      validationErrors: [],
      isRecording: false,
      isOnline: true,
      lastSavedTransaction: null,
      recordTransaction: vi.fn(),
    }
  })

  it('surfaces Close Previous Shift action when a stale previous-day session blocks today shift and closes it on click', async () => {
    const onOpenSessionClick = vi.fn()
    render(<TransactionSummaryPanel onOpenSessionClick={onOpenSessionClick} />)

    expect(screen.getAllByText(/No Active Shift Session/i).length).toBeGreaterThan(0)
    const closeBtn = screen.getByRole('button', { name: /Close Previous Shift \(SH-20261205-E-TEST\)/i })
    expect(closeBtn).toBeTruthy()

    fireEvent.click(closeBtn)
    await waitFor(() => {
      expect(mockCloseSession).toHaveBeenCalledWith('SH-20261205-E-TEST')
    })
  })
})
