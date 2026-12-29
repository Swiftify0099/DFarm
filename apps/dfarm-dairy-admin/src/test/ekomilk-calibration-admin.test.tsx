// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@/i18n/I18nContext'
import { EkomilkCalibrationPanel } from '@/components/devices/EkomilkCalibrationPanel'
import { api } from '@/api'
import { ApiError } from '@/api/client'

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
    appVersion: 'dfarm-ekomilk-kam98-ble-1.2.0',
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
      firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.2.0',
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
      allPasscodesConfigured: false,
      ticketKeyProvisioned: false,
      ticketKeyId: null,
    })
    vi.spyOn(api.devices, 'getCalibrationAudit').mockResolvedValue([])
    vi.spyOn(api.devices, 'updateCalibrationPasscodes').mockResolvedValue({
      passcodes: [
        { slot: 1, configured: true, maskedDisplay: '••••••••', updatedAt: '2026-12-28T00:00:00.000Z', keyReference: 'v1' },
        { slot: 2, configured: true, maskedDisplay: '••••••••', updatedAt: '2026-12-28T00:00:00.000Z', keyReference: 'v1' },
        { slot: 3, configured: true, maskedDisplay: '••••••••', updatedAt: '2026-12-28T00:00:00.000Z', keyReference: 'v1' },
      ],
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

  it('keeps manual keypad buttons out of the main workflow and blocks Run Calibration with clear prerequisites', async () => {
    renderPanel()
    expect(await screen.findByText('EKOMILK Calibration & Keypad Control')).toBeTruthy()

    // Manual keypad buttons must NOT be visible in the main calibration view
    expect(screen.queryByRole('button', { name: /MODE/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /GPIO25/i })).toBeNull()

    // Single primary Run Calibration button exists and is disabled when prerequisites fail
    const runBtn = screen.getByRole('button', { name: /Run Calibration/i }) as HTMLButtonElement
    expect(runBtn.disabled).toBe(true)

    // Clear granular blocker reasons shown
    expect(await screen.findByText(/BLE_NOT_CONNECTED/i)).toBeTruthy()
    expect(screen.getByText(/CALIBRATION_PASSCODES_INCOMPLETE/i)).toBeTruthy()
    expect(screen.getAllByText(/SERVER_KEY_NOT_PROVISIONED/i).length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText(/HARDWARE_SEQUENCE_NOT_VERIFIED/i).length).toBeGreaterThan(0)
    expect(screen.getByText(/CALIBRATION_PARAMETER_REQUIRED/i)).toBeTruthy()
    // Diagnostics matrix displays all key rows and honest Not Available current value
    expect(screen.getByTestId('calibration-diagnostics-matrix')).toBeTruthy()
    expect(screen.getByText(/Current Value is Not Available/i)).toBeTruthy()
    expect(screen.getAllByText('Not Available').length).toBeGreaterThanOrEqual(2)

    // Direction + / - controls work cleanly
    const minusBtn = screen.getByRole('button', { name: 'Direction -' })
    fireEvent.click(minusBtn)
    expect(minusBtn.className).toContain('bg-red-600')
  })

  it('renders masked passcode fields, clears them after save, shows structured 503 schema errors, and never stores secrets in localStorage', async () => {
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
    fireEvent.change(p3, { target: { value: 'SecretC3' } })
    fireEvent.click(screen.getByRole('button', { name: /Save Encrypted Passcodes/i }))

    await waitFor(() => {
      expect(api.devices.updateCalibrationPasscodes).toHaveBeenCalledWith(
        'DFARM-ESP32-AABBCCDDEEFF',
        expect.objectContaining({
          slots: [
            { slot: 1, value: 'SecretA1' },
            { slot: 2, value: 'SecretB2' },
            { slot: 3, value: 'SecretC3' },
          ],
        })
      )
    })

    expect(p1.value).toBe('')
    expect(p2.value).toBe('')
    expect(p3.value).toBe('')
    expect(localStorage.length).toBe(0)

    // Structured 503 schema-not-ready error banner
    vi.spyOn(api.devices, 'updateCalibrationPasscodes').mockRejectedValueOnce(
      new ApiError('Missing tables', 'CALIBRATION_SCHEMA_NOT_READY', 503)
    )
    fireEvent.change(p1, { target: { value: 'SecretX1' } })
    fireEvent.click(screen.getByRole('button', { name: /Save Encrypted Passcodes/i }))
    expect(await screen.findByText(/CALIBRATION_SCHEMA_NOT_READY/i)).toBeTruthy()
    expect(await screen.findByText(/migration 078/i)).toBeTruthy()
  })

  it('reveals manual keypad, Developer Mode confirmation, and pending ±0.10 log only inside Diagnostics / Expert Tools', async () => {
    renderPanel()
    const diagToggle = await screen.findByRole('button', { name: /Diagnostics \/ Expert Tools/i })
    fireEvent.click(diagToggle)

    expect(await screen.findByText('Developer Mode Confirmation')).toBeTruthy()
    expect(screen.getByText(/GPIO25/i)).toBeTruthy()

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

  it('uses deviceIdentifier (not UUID) for display and BLE trust matching with /dairy-admin/stations payloads', async () => {
    const { AdminEkomilkBleClient } = await import('@/utils/ekomilkBleClient')
    const { signEsp32BridgeEnvelope } = await import('@dfarm/shared-types')
    const uuidStations = [
      {
        deviceId: '11111111-2222-3333-4444-555555555555',
        deviceIdentifier: 'DFARM-ESP32-3076F592AE50',
        hardwareSerial: 'DFARM-ESP32-3076F592AE50',
        deviceName: 'Station (DFARM-ESP32-3076F592AE50)',
        deviceType: 'COUNTER_TERMINAL',
        centerId: 'ctr-1',
        centerName: 'Main Center',
        centerCode: 'CTR-1',
        statusClassification: 'ONLINE',
        isBlocked: false,
        pendingQueueCount: 0,
        appVersion: 'dfarm-ekomilk-kam98-ble-1.2.0',
      },
    ] as any[]

    const updateSpy = vi.spyOn(AdminEkomilkBleClient.prototype, 'updateTrustContext')

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    render(
      <I18nProvider>
        <QueryClientProvider client={qc}>
          <EkomilkCalibrationPanel stations={uuidStations} isOnline={true} />
        </QueryClientProvider>
      </I18nProvider>
    )

    expect(await screen.findByText(/Machine: DFARM-ESP32-3076F592AE50/i)).toBeTruthy()
    expect(screen.queryByText(/Machine: 11111111-2222-3333-4444-555555555555/i)).toBeNull()
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        registeredDevices: [
          expect.objectContaining({
            deviceId: 'DFARM-ESP32-3076F592AE50',
            organizationId: 'org-1',
            centerId: 'ctr-1',
          }),
        ],
      })
    )

    // Verify AdminEkomilkBleClient accepts an envelope from the registered ESP32 identifier
    const client = new AdminEkomilkBleClient()
    client.updateTrustContext({
      activeOrganizationId: 'org-1',
      activeCenterId: 'ctr-1',
      registeredDevices: updateSpy.mock.calls[0]![0].registeredDevices!,
    })
    const env = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'HEARTBEAT',
      bridgeDeviceId: 'DFARM-ESP32-3076F592AE50',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 1,
      sentAtMs: 1000,
      encoding: 'UTF8_ASCII',
      payload: 'OK',
      firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.2.0',
    })
    const raw = new TextEncoder().encode(`${JSON.stringify(env)}\n`)
    ;(client as any).handleNotification({ target: { value: new DataView(raw.buffer) } })
    expect(client.getSnapshot().trustStatus).toBe('VERIFIED_REGISTERED')
  })

  it('displays explicit blockers for RX missing, identity mismatch, trust unverified, and never enables Run Calibration when blocked', async () => {
    const { AdminEkomilkBleClient } = await import('@/utils/ekomilkBleClient')
    const { evaluateCalibrationReadiness, evaluateTicketKeyProvisioningState } = await import('@dfarm/shared-types')

    // 1. RX missing -> BLE_RX_NOT_READY
    const noRx = evaluateCalibrationReadiness({
      isAuthorizedOwnerOrAdmin: true,
      hasRegisteredActiveMachine: true,
      deviceRevokedOrBlocked: false,
      machineProfile: null,
      bleConnected: false,
      bleMatchesSelectedDevice: false,
      bleGattConnected: true,
      bleTxReady: true,
      bleRxReady: false,
      bleTrustStatus: 'UNVERIFIED',
      bleBridgeDeviceId: null,
      selectedStationIdentifier: 'DFARM-ESP32-AABBCCDDEEFF',
      allPasscodesConfigured: true,
      ticketKeyProvisioned: true,
      ticketKeyVerificationState: 'PENDING_DEVICE_CHECK',
      selectedParameterId: null,
      direction: '+',
      points: 1,
    })
    expect(noRx.ready).toBe(false)
    expect(noRx.blockers.some((b) => b.code === 'BLE_RX_NOT_READY')).toBe(true)
    expect(noRx.blockers.some((b) => b.code === 'DEVICE_KEY_VERIFICATION_PENDING')).toBe(true)

    // 2. Identity mismatch -> BLE_DEVICE_ID_MISMATCH
    const mismatch = evaluateCalibrationReadiness({
      isAuthorizedOwnerOrAdmin: true,
      hasRegisteredActiveMachine: true,
      deviceRevokedOrBlocked: false,
      machineProfile: null,
      bleConnected: true,
      bleMatchesSelectedDevice: false,
      bleGattConnected: true,
      bleTxReady: true,
      bleRxReady: true,
      bleTrustStatus: 'VERIFIED_REGISTERED',
      bleBridgeDeviceId: 'DFARM-ESP32-999999999999',
      selectedStationIdentifier: 'DFARM-ESP32-AABBCCDDEEFF',
      allPasscodesConfigured: true,
      ticketKeyProvisioned: true,
      ticketKeyVerificationState: 'DEVICE_KEY_VERIFIED',
      selectedParameterId: null,
      direction: '+',
      points: 1,
    })
    expect(mismatch.ready).toBe(false)
    expect(mismatch.blockers.some((b) => b.code === 'BLE_DEVICE_ID_MISMATCH')).toBe(true)

    // 3. Trust unverified -> BLE_TRUST_UNVERIFIED
    const untrusted = evaluateCalibrationReadiness({
      isAuthorizedOwnerOrAdmin: true,
      hasRegisteredActiveMachine: true,
      deviceRevokedOrBlocked: false,
      machineProfile: null,
      bleConnected: true,
      bleMatchesSelectedDevice: false,
      bleGattConnected: true,
      bleTxReady: true,
      bleRxReady: true,
      bleTrustStatus: 'UNREGISTERED_DEVICE',
      bleTrustRejectionReason: 'Not registered',
      bleBridgeDeviceId: 'DFARM-ESP32-AABBCCDDEEFF',
      selectedStationIdentifier: 'DFARM-ESP32-AABBCCDDEEFF',
      allPasscodesConfigured: true,
      ticketKeyProvisioned: true,
      ticketKeyVerificationState: 'DEVICE_KEY_VERIFIED',
      selectedParameterId: null,
      direction: '+',
      points: 1,
    })
    expect(untrusted.ready).toBe(false)
    expect(untrusted.blockers.some((b) => b.code === 'BLE_TRUST_UNVERIFIED')).toBe(true)

    // 4. All verified prerequisites present (synthetic test profile) -> ready === true
    const verifiedProfile = {
      profileId: 'SYNTH_VERIFIED',
      model: 'TEST',
      hardwareRevision: 'R1',
      supportedFirmwareVersions: ['dfarm-ekomilk-kam98-ble-1.2.0'],
      keypadPulseMs: 250,
      oemSequenceVerified: true,
      verificationEvidence: 'SYNTHETIC_UNIT_TEST',
      parameters: [
        {
          id: 'SIM_P1',
          label: 'Sim Param',
          unit: '%',
          stepValueInt: 10,
          scaleDivisor: 100,
          minPoints: 1,
          maxPoints: 5,
          defaultPoints: 1,
          minValueInt: 400,
          maxValueInt: 500,
          oemVerified: true,
          verificationRef: 'SYNTHETIC_UNIT_TEST',
        },
      ],
      missingVerificationItems: [],
    }
    const keyState = evaluateTicketKeyProvisioningState({
      serverKeyProvisioned: true,
      serverKeyId: 'A1B2C3D4',
      nonceResponse: { keyId: 'A1B2C3D4', capabilities: 'CAL_TICKET_V1,CAL_TICKET_V1_MBEDTLS_GCM' },
    })
    expect(keyState.state).toBe('DEVICE_KEY_VERIFIED')
    const allReady = evaluateCalibrationReadiness({
      isAuthorizedOwnerOrAdmin: true,
      hasRegisteredActiveMachine: true,
      deviceRevokedOrBlocked: false,
      machineProfile: verifiedProfile,
      bleConnected: true,
      bleMatchesSelectedDevice: true,
      bleGattConnected: true,
      bleTxReady: true,
      bleRxReady: true,
      bleTrustStatus: 'VERIFIED_REGISTERED',
      bleBridgeDeviceId: 'DFARM-ESP32-AABBCCDDEEFF',
      selectedStationIdentifier: 'DFARM-ESP32-AABBCCDDEEFF',
      allPasscodesConfigured: true,
      ticketKeyProvisioned: true,
      ticketKeyVerificationState: keyState.state,
      selectedParameterId: 'SIM_P1',
      direction: '+',
      points: 2,
      currentValueInt: 450,
      requireCurrentValue: true,
    })
    expect(allReady.ready).toBe(true)
    expect(allReady.blockers).toHaveLength(0)

    // Missing current value blocks readiness when requireCurrentValue is true
    const noCurrent = evaluateCalibrationReadiness({
      isAuthorizedOwnerOrAdmin: true,
      hasRegisteredActiveMachine: true,
      deviceRevokedOrBlocked: false,
      machineProfile: verifiedProfile,
      bleConnected: true,
      bleMatchesSelectedDevice: true,
      bleGattConnected: true,
      bleTxReady: true,
      bleRxReady: true,
      bleTrustStatus: 'VERIFIED_REGISTERED',
      bleBridgeDeviceId: 'DFARM-ESP32-AABBCCDDEEFF',
      selectedStationIdentifier: 'DFARM-ESP32-AABBCCDDEEFF',
      allPasscodesConfigured: true,
      ticketKeyProvisioned: true,
      ticketKeyVerificationState: keyState.state,
      selectedParameterId: 'SIM_P1',
      direction: '+',
      points: 2,
      currentValueInt: null,
      requireCurrentValue: true,
    })
    expect(noCurrent.ready).toBe(false)
    expect(noCurrent.blockers.some((b) => b.code === 'CALIBRATION_CURRENT_VALUE_UNAVAILABLE')).toBe(true)

    // Ensure AdminEkomilkBleClient is cleanly instantiated with separated GATT/TX/RX flags
    const snap = new AdminEkomilkBleClient().getSnapshot()
    expect(snap.gattConnected).toBe(false)
    expect(snap.txReady).toBe(false)
    expect(snap.rxReady).toBe(false)
  })

  it('renders 10-item KAM98-2A checklist inside Diagnostics / Expert Tools', async () => {
    renderPanel()
    fireEvent.click(await screen.findByRole('button', { name: /Diagnostics \/ Expert Tools/i }))
    expect(await screen.findByText('KAM98-2A Physical Verification Checklist')).toBeTruthy()
    expect(screen.getByText(/Exact KAM98-2A PCB \/ hardware revision/i)).toBeTruthy()
    expect(screen.getByText(/250 ms vs 550 ms/i)).toBeTruthy()
  })
})
