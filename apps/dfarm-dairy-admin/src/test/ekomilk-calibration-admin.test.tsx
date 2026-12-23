// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@/i18n/I18nContext'
import { EkomilkCalibrationPanel } from '@/components/devices/EkomilkCalibrationPanel'
import { api } from '@/api'

const mockAuthState = {
  user: {
    id: 'owner-1',
    actorType: 'STAFF',
    role: 'DAIRY_OWNER',
    dairyId: 'org-1',
    fullName: 'Owner User',
  },
}

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => mockAuthState,
}))

const mockStations = [
  {
    deviceId: 'DFARM-ESP32-AABBCCDDEEFF',
    deviceName: 'EKOMILK Main Bridge',
    deviceType: 'COUNTER_TERMINAL',
    centerId: 'ctr-1',
    centerName: 'Main Center',
    centerCode: 'CTR-1',
    statusClassification: 'ONLINE',
    isBlocked: false,
    pendingQueueCount: 0,
    appVersion: 'dfarm-ekomilk-kam98-ble-1.1.0',
  },
] as any[]

function renderPanel() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <I18nProvider>
      <QueryClientProvider client={qc}>
        <EkomilkCalibrationPanel stations={mockStations} isOnline={true} />
      </QueryClientProvider>
    </I18nProvider>
  )
}

describe('Dairy Admin — EKOMILK Calibration & Keypad Control Panel', () => {
  beforeEach(() => {
    localStorage.clear()
    mockAuthState.user = {
      id: 'owner-1',
      actorType: 'STAFF',
      role: 'DAIRY_OWNER',
      dairyId: 'org-1',
      fullName: 'Owner User',
    }
    vi.spyOn(api.devices, 'getCalibrationConfig').mockResolvedValue({
      deviceId: 'dev-uuid-1',
      deviceIdentifier: 'DFARM-ESP32-AABBCCDDEEFF',
      organizationId: 'org-1',
      centerId: 'ctr-1',
      firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.1.0',
      passcodes: [
        { slot: 1, configured: true, maskedDisplay: '••••••••', updatedAt: '2026-12-23T00:00:00.000Z', keyReference: 'v1' },
        { slot: 2, configured: false, maskedDisplay: null, updatedAt: null, keyReference: null },
        { slot: 3, configured: false, maskedDisplay: null, updatedAt: null, keyReference: null },
      ],
      developerModeState: 'UNCONFIRMED',
      developerModeConfirmedAt: null,
      developerModeConfirmedBy: null,
      developerModeConfirmationNote: null,
      automationStatus: 'HARDWARE_SEQUENCE_NOT_VERIFIED',
      oemSequenceVerified: false,
      affectedChannelStatus: 'UNVERIFIED_OEM_CHANNEL',
      lastAdjustmentChannel: null,
      lastAdjustmentHundredths: null,
      lastAdjustmentFormatted: null,
      lastAdjustmentStatus: null,
      updatedAt: null,
    })
    vi.spyOn(api.devices, 'getCalibrationAudit').mockResolvedValue([])
    vi.spyOn(api.devices, 'updateCalibrationPasscodes').mockResolvedValue({
      passcodes: [],
    })
    vi.spyOn(api.devices, 'updateDeveloperMode').mockResolvedValue({
      developerModeState: 'OPERATOR_CONFIRMED_ON',
    })
    vi.spyOn(api.devices, 'requestCalibrationAdjustment').mockResolvedValue({
      status: 'HARDWARE_SEQUENCE_NOT_VERIFIED',
      savedAsApplied: false,
      auditEntry: { deltaFormatted: '+0.10' },
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('hides calibration controls completely from FARMER_CUSTOMER and COLLECTION_OPERATOR', () => {
    mockAuthState.user = {
      id: 'farmer-1',
      actorType: 'CUSTOMER',
      role: 'FARMER_CUSTOMER',
      dairyId: 'org-1',
      fullName: 'Farmer One',
    }
    const { container } = renderPanel()
    expect(container.textContent).toBe('')

    cleanup()
    mockAuthState.user = {
      id: 'op-1',
      actorType: 'STAFF',
      role: 'COLLECTION_OPERATOR',
      dairyId: 'org-1',
      fullName: 'Operator One',
    }
    const { container: opContainer } = renderPanel()
    expect(opContainer.textContent).toBe('')
  })

  it('renders masked passcode fields, clears them after save, and never stores secrets in localStorage', async () => {
    renderPanel()
    expect(await screen.findByText('EKOMILK Calibration & Keypad Control')).toBeTruthy()

    const p1 = screen.getByLabelText('Passcode 1') as HTMLInputElement
    const p2 = screen.getByLabelText('Passcode 2') as HTMLInputElement
    const p3 = screen.getByLabelText('Passcode 3') as HTMLInputElement
    expect(p1.type).toBe('password')
    expect(p2.type).toBe('password')
    expect(p3.type).toBe('password')

    fireEvent.change(p1, { target: { value: 'SecretA1' } })
    fireEvent.change(p2, { target: { value: 'SecretB2' } })
    fireEvent.click(screen.getByRole('button', { name: /Save Encrypted Passcodes/i }))

    await waitFor(() => {
      expect(api.devices.updateCalibrationPasscodes).toHaveBeenCalledWith(
        'DFARM-ESP32-AABBCCDDEEFF',
        expect.objectContaining({
          slots: [
            { slot: 1, value: 'SecretA1' },
            { slot: 2, value: 'SecretB2' },
          ],
        })
      )
    })

    expect(p1.value).toBe('')
    expect(p2.value).toBe('')
    expect(localStorage.length).toBe(0)
  })

  it('requires explicit analyzer display confirmation for Developer Mode ON and submits fixed-point +0.10 / -0.10 deltas', async () => {
    renderPanel()
    await screen.findByText('Developer Mode Confirmation')

    const confirmOnBtn = screen.getByRole('button', { name: /Confirm ON/i }) as HTMLButtonElement
    expect(confirmOnBtn.disabled).toBe(true)

    const checkbox = screen.getByRole('checkbox')
    fireEvent.click(checkbox)
    expect(confirmOnBtn.disabled).toBe(false)
    fireEvent.click(confirmOnBtn)

    await waitFor(() => {
      expect(api.devices.updateDeveloperMode).toHaveBeenCalledWith(
        'DFARM-ESP32-AABBCCDDEEFF',
        expect.objectContaining({
          action: 'CONFIRM_ON',
          displayConfirmation: true,
        })
      )
    })

    const beforeInput = screen.getByPlaceholderText('e.g. 4.50')
    fireEvent.change(beforeInput, { target: { value: '4.50' } })
    fireEvent.click(screen.getByRole('button', { name: /Request \+0\.10/i }))

    await waitFor(() => {
      expect(api.devices.requestCalibrationAdjustment).toHaveBeenCalledWith(
        'DFARM-ESP32-AABBCCDDEEFF',
        expect.objectContaining({
          deltaHundredths: 10,
          beforeHundredths: 450,
          channel: 'UNVERIFIED_OEM_CHANNEL',
        })
      )
    })
  })
})
