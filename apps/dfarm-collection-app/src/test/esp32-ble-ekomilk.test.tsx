// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import {
  KAM98_2A_CAPTURED_FIXTURE_29_DIGIT,
  decodeKam98FixedWidthFrame,
  evaluateEkomilkMilkCollectionSuitability,
  signEsp32BridgeEnvelope,
} from '@dfarm/shared-types'
import {
  Esp32BleGatewayDriver,
  NUS_RX_CHAR_UUID,
  NUS_SERVICE_UUID,
  NUS_TX_CHAR_UUID,
} from '@/drivers/Esp32BleGatewayDriver'

const mockHardware = vi.hoisted(() => ({
  value: null as any,
}))

vi.mock('@/context/HardwareContext', () => ({
  useHardware: () => mockHardware.value,
}))

import { MeasurementPanel } from '@/components/workspace/MeasurementPanel'

describe('Phase 9 — Collection Web ESP32 BLE GATT Gateway Driver', () => {
  let driver: Esp32BleGatewayDriver

  beforeEach(() => {
    driver = new Esp32BleGatewayDriver()
    driver.updateTrustContext({
      activeOrganizationId: 'org-1',
      activeCenterId: 'center-1',
      registeredDevices: [
        {
          deviceId: 'DFARM-ESP32-112233445566',
          organizationId: 'org-1',
          centerId: 'center-1',
          revoked: false,
          paired: true,
          firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.0.0',
        },
        {
          deviceId: 'DFARM-ESP32-REVOKED',
          organizationId: 'org-1',
          centerId: 'center-1',
          revoked: true,
          paired: true,
        },
      ],
    })
  })

  it('uses the canonical Nordic UART Service UUIDs', () => {
    expect(NUS_SERVICE_UUID).toBe('6e400001-b5a3-f393-e0a9-e50e24dcca9e')
    expect(NUS_RX_CHAR_UUID).toBe('6e400002-b5a3-f393-e0a9-e50e24dcca9e')
    expect(NUS_TX_CHAR_UUID).toBe('6e400003-b5a3-f393-e0a9-e50e24dcca9e')
  })

  it('discovers RX/TX characteristics, writes KEY|<id>|<key>, matches KEY_ACK without polluting measurements, and handles busy/timeout/disconnect', async () => {
    const written: string[] = []
    const txListeners = new Set<(evt: any) => void>()
    const disconnectListeners = new Set<() => void>()
    const fakeRxChar = {
      writeValueWithResponse: vi.fn(async (bytes: Uint8Array) => {
        written.push(new TextDecoder().decode(bytes))
      }),
    }
    const fakeTxChar = {
      startNotifications: vi.fn(async () => {}),
      addEventListener: vi.fn((_evt: string, fn: any) => txListeners.add(fn)),
      removeEventListener: vi.fn((_evt: string, fn: any) => txListeners.delete(fn)),
    }
    const fakeService = {
      getCharacteristic: vi.fn(async (uuid: string) => {
        if (uuid === NUS_TX_CHAR_UUID) return fakeTxChar
        if (uuid === NUS_RX_CHAR_UUID) return fakeRxChar
        throw new Error(`Unexpected UUID ${uuid}`)
      }),
    }
    const fakeDevice = {
      id: 'ble-dev-1',
      name: 'DDFarm-EKOMILK',
      gatt: {
        connected: true,
        connect: vi.fn(async () => ({
          getPrimaryService: vi.fn(async () => fakeService),
        })),
        disconnect: vi.fn(() => {
          fakeDevice.gatt.connected = false
        }),
      },
      addEventListener: vi.fn((_evt: string, fn: any) => disconnectListeners.add(fn)),
      removeEventListener: vi.fn((_evt: string, fn: any) => disconnectListeners.delete(fn)),
    }

    const origBluetooth = (navigator as any).bluetooth
    const origSecure = window.isSecureContext
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      value: true,
    })
    Object.defineProperty(navigator, 'bluetooth', {
      configurable: true,
      value: { requestDevice: vi.fn(async () => fakeDevice) },
    })

    const framesReceived: any[] = []
    driver.onDecodedFrame((f) => framesReceived.push(f))

    try {
      const ok = await driver.connect()
      expect(ok).toBe(true)
      expect(driver.getSnapshot().rxCharacteristicReady).toBe(true)

      // 1. Send MODE command and verify BUSY while pending
      const pMode = driver.sendKeypadCommand('MODE', { timeoutMs: 1500, nowMs: 1_790_000_000_000 })
      await vi.waitFor(() => expect(written).toHaveLength(1))
      const match = /^KEY\|(\d+)\|MODE$/.exec(written[0]!)
      expect(match).not.toBeNull()
      const cmdId = Number(match![1])

      const busyRes = await driver.sendKeypadCommand('UP')
      expect(busyRes.ok).toBe(false)
      expect(busyRes.status).toBe('BUSY')

      // 2. Deliver matching CRC-verified KEY_ACK diagnostic envelope
      const ackEnv = signEsp32BridgeEnvelope({
        v: 1,
        msgType: 'DIAGNOSTICS',
        bridgeDeviceId: 'DFARM-ESP32-112233445566',
        sourceHardware: 'EKOMILK_RS232_MAX3232',
        sequence: 100,
        sentAtMs: 9999,
        firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.1.0',
        encoding: 'UTF8_ASCII',
        payload: `KEY_ACK|${cmdId}|MODE|PULSED`,
      })
      const encodedAck = new TextEncoder().encode(`${JSON.stringify(ackEnv)}\n`)
      driver.ingestChunk(encodedAck, 1_790_000_000_300)

      const res = await pMode
      expect(res.ok).toBe(true)
      expect(res.status).toBe('ACK_SUCCESS')
      expect(res.commandId).toBe(cmdId)
      expect(framesReceived).toHaveLength(0) // KEY_ACK never treated as milk reading!
      expect(driver.getFreshFrame()).toBeNull()

      // 3. Timeout when no ACK arrives
      const timeoutRes = await driver.sendKeypadCommand('DOWN', { timeoutMs: 500 })
      expect(timeoutRes.ok).toBe(false)
      expect(timeoutRes.status).toBe('TIMEOUT')

      // 4. Disconnect settles pending command cleanly
      const pPending = driver.sendKeypadCommand('OK', { timeoutMs: 5000 })
      await vi.waitFor(() => expect(written).toHaveLength(3))
      await driver.disconnect()
      const discRes = await pPending
      expect(discRes.ok).toBe(false)
      expect(discRes.status).toBe('DISCONNECTED')
      expect(driver.getSnapshot().rxCharacteristicReady).toBe(false)
    } finally {
      Object.defineProperty(window, 'isSecureContext', { configurable: true, value: origSecure })
      Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: origBluetooth })
    }
  })

  it('reassembles split 20-byte BLE notifications, verifies CRC & registration, and decodes KAM98-2A 29-digit frames identically', () => {
    const receivedFrames: any[] = []
    const unsub = driver.onDecodedFrame((evt) => receivedFrames.push(evt))

    const env = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'RAW_SERIAL_FRAME',
      bridgeDeviceId: 'DFARM-ESP32-112233445566',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 10,
      sentAtMs: 12000,
      firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.0.0',
      baudRate: 2400,
      encoding: 'UTF8_ASCII',
      payload: KAM98_2A_CAPTURED_FIXTURE_29_DIGIT,
    })

    const line = `${JSON.stringify(env)}\n`
    const bytes = new TextEncoder().encode(line)
    for (let i = 0; i < bytes.length; i += 20) {
      driver.ingestChunk(bytes.slice(i, i + 20), 50000)
    }

    expect(receivedFrames).toHaveLength(1)
    expect(receivedFrames[0].frame.channels.fat.value).toBe(4.5)
    expect(receivedFrames[0].frame.channels.snf.value).toBe(9.6)
    expect(receivedFrames[0].frame.channels.clr.value).toBe(33.18)
    expect(receivedFrames[0].frame.channels.addedWater.value).toBe(0)
    expect(receivedFrames[0].frame.channels.protein.value).toBe(0)
    expect(receivedFrames[0].frame.unknownFields).toEqual({
      unknownA: '000000',
      unknownB: '04728',
    })
    expect(receivedFrames[0].suitability.suitableForCollection).toBe(true)

    const fresh = driver.getFreshFrame(60_000, 55_000)
    expect(fresh).not.toBeNull()
    expect(driver.getFreshFrame(60_000, 120_000)).toBeNull()

    // Replayed sequence must be rejected
    driver.ingestChunk(line, 56_000)
    expect(driver.getSnapshot().rejectedPackets).toBe(1)
    expect(driver.getSnapshot().trustStatus).toBe('REPLAY_SEQUENCE_REJECTED')

    unsub()
  })

  it('keeps UNREGISTERED_DEVICE in read-only diagnosticPreview and never emits it as a trusted frame', () => {
    const trustedFrames: any[] = []
    driver.onDecodedFrame((evt) => trustedFrames.push(evt))

    const env = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'RAW_SERIAL_FRAME',
      bridgeDeviceId: 'DFARM-ESP32-UNKNOWN',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 1,
      sentAtMs: 1000,
      encoding: 'UTF8_ASCII',
      payload: KAM98_2A_CAPTURED_FIXTURE_29_DIGIT,
    })

    driver.ingestChunk(`${JSON.stringify(env)}\n`, 10_000)
    expect(trustedFrames).toHaveLength(0)
    expect(driver.getFreshFrame(60_000, 10_000)).toBeNull()
    expect(driver.getSnapshot().trustStatus).toBe('UNREGISTERED_DEVICE')
    expect(driver.getSnapshot().diagnosticPreview?.frame.channels.fat.value).toBe(4.5)
    expect(driver.getSnapshot().diagnosticPreview?.bridgeDeviceId).toBe('DFARM-ESP32-UNKNOWN')
  })

  it('rejects CRC-tampered frames and revoked devices strictly without previewing them', () => {
    const env = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'RAW_SERIAL_FRAME',
      bridgeDeviceId: 'DFARM-ESP32-112233445566',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 20,
      sentAtMs: 5000,
      encoding: 'UTF8_ASCII',
      payload: KAM98_2A_CAPTURED_FIXTURE_29_DIGIT,
    })

    driver.ingestChunk(`${JSON.stringify({ ...env, payload: '09900960331800000000000004728' })}\n`)
    expect(driver.getSnapshot().trustStatus).toBe('CRC_FAILED')
    expect(driver.getSnapshot().crcFailureCount).toBe(1)
    expect(driver.getSnapshot().diagnosticPreview).toBeNull()
    expect(driver.getFreshFrame()).toBeNull()

    const revoked = signEsp32BridgeEnvelope({
      ...env,
      bridgeDeviceId: 'DFARM-ESP32-REVOKED',
      sequence: 21,
    })
    driver.ingestChunk(`${JSON.stringify(revoked)}\n`)
    expect(driver.getSnapshot().status).toBe('REVOKED')
    expect(driver.getSnapshot().trustStatus).toBe('REVOKED_DEVICE')
    expect(driver.getSnapshot().diagnosticPreview).toBeNull()
  })

  it('preserves water diagnostic zero frames yet marks them unsuitable for milk collection', () => {
    const waterEnv = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'RAW_SERIAL_FRAME',
      bridgeDeviceId: 'DFARM-ESP32-112233445566',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 30,
      sentAtMs: 9000,
      encoding: 'UTF8_ASCII',
      payload: '00000000000000000000000000000',
    })

    driver.ingestChunk(`${JSON.stringify(waterEnv)}\n`, 15_000)
    const snap = driver.getSnapshot()
    expect(snap.latestFrame?.channels.snf.status).toBe('MEASURED')
    expect(snap.latestFrame?.channels.snf.value).toBe(0)
    expect(snap.latestSuitability?.suitableForCollection).toBe(false)
    expect(snap.latestSuitability?.isWaterDiagnosticCandidate).toBe(true)
  })
})

describe('Phase 9 — MeasurementPanel ESP32 BLE UI Integration', () => {
  afterEach(() => {
    cleanup()
  })

  function buildBaseHardwareMock(overrides: Record<string, any> = {}) {
    return {
      measurements: {
        milkCategory: 'COW',
        fat: 0,
        snf: 0,
        clrDensity: null,
        temperatureCelsius: null,
        weightLiters: 0,
        analyzerConnected: false,
        scaleConnected: false,
        scaleStable: false,
        opticalLactometerOk: false,
        readingsValid: false,
        validationErrors: [],
      },
      measurementProvenance: {
        weightSource: 'MANUAL',
        fatSource: 'MANUAL',
        snfSource: 'MANUAL',
        clrSource: 'MANUAL',
        manualOverride: false,
        overrideReason: null,
      },
      setMeasurementProvenance: vi.fn(),
      updateMeasurements: vi.fn(),
      tareScale: vi.fn(),
      snfFormula: {
        versionNumber: 1,
        clrFactor: 0.25,
        fatFactor: 0.2,
        constantOffset: 0.36,
        minValidClr: 18,
        maxValidClr: 40,
      },
      measurementConfig: {
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: true,
        snfRequired: true,
        snfUsedForRate: true,
        degreeEnabled: true,
        degreeRequired: false,
        degreeUsedForRate: false,
        pricingAxesMode: 'FAT_SNF',
        versionNumber: 1,
        centerId: 'center-1',
      },
      rateSyncStatus: { synced: true, lastSyncedAt: null, lastError: null },
      collectionWorkflowState: 'IDLE',
      activeAttempt: null,
      connectEsp32Analyzer: vi.fn(async () => true),
      disconnectEsp32Analyzer: vi.fn(async () => {}),
      refreshEsp32TrustRegistry: vi.fn(async () => {}),
      applyEsp32AnalyzerReading: vi.fn(() => ({ applied: true })),
      ...overrides,
    }
  }

  it('shows verified live KAM98-2A channels (read-only Water/Protein) and triggers applyEsp32AnalyzerReading', () => {
    const decoded = decodeKam98FixedWidthFrame(KAM98_2A_CAPTURED_FIXTURE_29_DIGIT, {
      requireMarkers: false,
      receivedAtMs: Date.now(),
    })
    const frame = decoded.frames[0]!
    const applyFn = vi.fn(() => ({ applied: true }))

    mockHardware.value = buildBaseHardwareMock({
      applyEsp32AnalyzerReading: applyFn,
      esp32GatewayState: {
        status: 'CONNECTED',
        deviceId: 'ble-id-1',
        bridgeDeviceId: 'DFARM-ESP32-112233445566',
        deviceName: 'DDFarm-EKOMILK',
        modelTarget: 'MILKANA_KAM98_2A',
        firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.0.0',
        rssiDbm: -60,
        trustStatus: 'VERIFIED_REGISTERED',
        reconnectAttempts: 0,
        acceptedPackets: 2,
        rejectedPackets: 0,
        crcFailureCount: 0,
        lastRawFrameStatus: 'DECODED_OK',
        lastError: null,
        isSupported: true,
        isSecureContext: true,
        unsupportedReason: null,
        latestFrame: frame,
        latestSuitability: evaluateEkomilkMilkCollectionSuitability(frame),
        diagnosticPreview: null,
        lastRejectedFrameReason: null,
      },
    })

    render(<MeasurementPanel />)
    expect(screen.getByText('EKOMILK KAM98-2A (ESP32 BLE)')).toBeTruthy()
    expect(screen.getByText('VERIFIED_REGISTERED')).toBeTruthy()
    expect(screen.getByText('4.5%')).toBeTruthy()
    expect(screen.getByText('9.6%')).toBeTruthy()
    expect(screen.getByText('33.18')).toBeTruthy()
    expect(screen.getByText(/Water \(RO\)/)).toBeTruthy()
    expect(screen.getByText(/Protein \(RO\)/)).toBeTruthy()

    const applyBtn = screen.getByRole('button', { name: /Use Analyzer Reading/i })
    expect((applyBtn as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(applyBtn)
    expect(applyFn).toHaveBeenCalledTimes(1)
  })

  it('disables Use Analyzer Reading for UNREGISTERED_DEVICE preview and water diagnostic zero frames', () => {
    const decoded = decodeKam98FixedWidthFrame(KAM98_2A_CAPTURED_FIXTURE_29_DIGIT, {
      requireMarkers: false,
      receivedAtMs: Date.now(),
    })
    const frame = decoded.frames[0]!

    mockHardware.value = buildBaseHardwareMock({
      esp32GatewayState: {
        status: 'CONNECTED',
        deviceId: 'ble-id-2',
        bridgeDeviceId: 'DFARM-ESP32-UNREG',
        deviceName: 'DDFarm-EKOMILK',
        modelTarget: 'MILKANA_KAM98_2A',
        firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.0.0',
        rssiDbm: -64,
        trustStatus: 'UNREGISTERED_DEVICE',
        reconnectAttempts: 0,
        acceptedPackets: 0,
        rejectedPackets: 1,
        crcFailureCount: 0,
        lastRawFrameStatus: 'PREVIEW_UNREGISTERED_DEVICE',
        lastError: 'Not registered',
        isSupported: true,
        isSecureContext: true,
        unsupportedReason: null,
        latestFrame: null,
        latestSuitability: null,
        diagnosticPreview: {
          bridgeDeviceId: 'DFARM-ESP32-UNREG',
          firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.0.0',
          trustStatus: 'UNREGISTERED_DEVICE',
          rejectionReason: 'Not registered',
          frame,
          suitability: evaluateEkomilkMilkCollectionSuitability(frame),
          receivedAtMs: frame.receivedAtMs,
        },
        lastRejectedFrameReason: null,
      },
    })

    render(<MeasurementPanel />)
    expect(screen.getByText(/READ-ONLY PREVIEW • UNREGISTERED/i)).toBeTruthy()
    expect(screen.getByText(/POST \/api\/v1\/devices\/register/i)).toBeTruthy()
    const applyBtn = screen.getByRole('button', { name: /Use Analyzer Reading/i })
    expect((applyBtn as HTMLButtonElement).disabled).toBe(true)

    cleanup()

    const waterDecoded = decodeKam98FixedWidthFrame('00000000000000000000000000000', {
      requireMarkers: false,
      receivedAtMs: Date.now(),
    })
    const waterFrame = waterDecoded.frames[0]!
    mockHardware.value = buildBaseHardwareMock({
      esp32GatewayState: {
        status: 'CONNECTED',
        deviceId: 'ble-id-3',
        bridgeDeviceId: 'DFARM-ESP32-112233445566',
        deviceName: 'DDFarm-EKOMILK',
        modelTarget: 'MILKANA_KAM98_2A',
        firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.0.0',
        rssiDbm: -61,
        trustStatus: 'VERIFIED_REGISTERED',
        reconnectAttempts: 0,
        acceptedPackets: 1,
        rejectedPackets: 0,
        crcFailureCount: 0,
        lastRawFrameStatus: 'DIAGNOSTIC_ONLY_UNSUITABLE',
        lastError: null,
        isSupported: true,
        isSecureContext: true,
        unsupportedReason: null,
        latestFrame: waterFrame,
        latestSuitability: evaluateEkomilkMilkCollectionSuitability(waterFrame),
        diagnosticPreview: null,
        lastRejectedFrameReason: null,
      },
    })

    render(<MeasurementPanel />)
    expect(screen.getByText(/Diagnostic only \(not suitable for normal milk collection\)/i)).toBeTruthy()
    const waterApplyBtn = screen.getByRole('button', { name: /Use Analyzer Reading/i })
    expect((waterApplyBtn as HTMLButtonElement).disabled).toBe(true)
  })
})
