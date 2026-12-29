// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import {
  KAM98_2A_CAPTURED_FIXTURE_29_DIGIT,
  decodeKam98FixedWidthFrame,
  evaluateEkomilkMilkCollectionSuitability,
  signEsp32BridgeEnvelope,
  validateMeasurementCaptureAgainstConfig,
} from '@dfarm/shared-types'
import {
  Esp32BleGatewayDriver,
  NUS_RX_CHAR_UUID,
  NUS_SERVICE_UUID,
  NUS_TX_CHAR_UUID,
  classifyEsp32PipelineStage,
  createWebBluetoothEsp32Transport,
} from '@/drivers/Esp32BleGatewayDriver'
import { MilkAnalyzerDriver } from '@/drivers/MilkAnalyzerDriver'
import { CollectionStateMachine } from '@/services/CollectionStateMachine'

const mockHardware = vi.hoisted(() => ({
  value: null as any,
}))

vi.mock('@/context/HardwareContext', () => ({
  useHardware: () => mockHardware.value,
}))

import { MeasurementPanel } from '@/components/workspace/MeasurementPanel'
import { DeviceDiagnostics } from '@/pages/devices/DeviceDiagnostics'
import { ReconnectWizard } from '@/pages/devices/ReconnectWizard'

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

    // After registering the bridge (even with legacy lowercase casing) and refreshing the trust registry,
    // trust updates cleanly without auto-applying the earlier untrusted diagnostic preview frame.
    driver.updateTrustContext({
      activeOrganizationId: 'org-1',
      activeCenterId: 'center-1',
      registeredDevices: [
        {
          deviceId: 'dfarm-esp32-unknown',
          organizationId: 'org-1',
          centerId: 'center-1',
          revoked: false,
          paired: true,
        },
      ],
    })
    expect(driver.getSnapshot().trustStatus).toBe('VERIFIED_REGISTERED')
    expect(driver.getSnapshot().lastRawFrameStatus).toBe('REGISTERED_AWAITING_FRESH_FRAME')
    expect(driver.getSnapshot().diagnosticPreview).toBeNull()
    expect(driver.getFreshFrame(60_000, 10_000)).toBeNull()
    expect(trustedFrames).toHaveLength(0)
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

  it('registers characteristicvaluechanged BEFORE startNotifications, slices pooled DataView byteOffset/byteLength strictly, and tracks heartbeat/frame diagnostics', async () => {
    const txListeners = new Set<(evt: any) => void>()
    const callOrder: string[] = []
    const hbEnv = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'HEARTBEAT',
      bridgeDeviceId: 'DFARM-ESP32-112233445566',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 40,
      sentAtMs: 9500,
      encoding: 'UTF8_ASCII',
      payload: 'OK',
    })

    const fakeTxChar = {
      addEventListener: vi.fn((_evt: string, fn: any) => {
        callOrder.push('addEventListener')
        txListeners.add(fn)
      }),
      removeEventListener: vi.fn((_evt: string, fn: any) => txListeners.delete(fn)),
      startNotifications: vi.fn(async () => {
        callOrder.push('startNotifications')
        // Fire immediate HEARTBEAT inside a larger pooled ArrayBuffer with non-zero byteOffset
        const jsonBytes = new TextEncoder().encode(`${JSON.stringify(hbEnv)}\n`)
        const pooled = new Uint8Array(jsonBytes.length + 12)
        pooled.fill(0x5a) // 'Z' guard bytes before and after valid slice
        pooled.set(jsonBytes, 5)
        const view = new DataView(pooled.buffer, 5, jsonBytes.length)
        for (const fn of txListeners) fn({ target: Object.assign(fakeTxChar, { value: view }) })
      }),
    }
    const fakeService = {
      getCharacteristic: vi.fn(async (uuid: string) => {
        if (uuid === NUS_TX_CHAR_UUID) return fakeTxChar
        throw new Error('no rx')
      }),
    }
    const fakeDevice = {
      id: 'web-dev-offset',
      name: 'DDFarm-EKOMILK',
      gatt: {
        connected: true,
        connect: vi.fn(async () => ({ getPrimaryService: vi.fn(async () => fakeService) })),
        disconnect: vi.fn(() => {}),
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }

    const origBluetooth = (navigator as any).bluetooth
    const origSecure = window.isSecureContext
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
    Object.defineProperty(navigator, 'bluetooth', {
      configurable: true,
      value: { requestDevice: vi.fn(async () => fakeDevice) },
    })

    try {
      const ok = await driver.connect()
      expect(ok).toBe(true)
      expect(callOrder.indexOf('addEventListener')).toBeLessThan(
        callOrder.indexOf('startNotifications')
      )
      const snap = driver.getSnapshot()
      expect(snap.notificationsSubscribed).toBe(true)
      expect(snap.acceptedPackets).toBe(1)
      expect(snap.lastHeartbeatAtMs).not.toBeNull()
      expect(snap.analyzerFramesReceived).toBe(0)
      expect(snap.lastSequence).toBe(40)

      // Overflow resets cleanly and next valid frame parses normally
      driver.ingestChunk('A'.repeat(17000))
      expect(driver.getSnapshot().lastRawFrameStatus).toBe('RX_BUFFER_OVERFLOW')

      const frameEnv = signEsp32BridgeEnvelope({
        v: 1,
        msgType: 'RAW_SERIAL_FRAME',
        bridgeDeviceId: 'DFARM-ESP32-112233445566',
        sourceHardware: 'EKOMILK_RS232_MAX3232',
        sequence: 41,
        sentAtMs: 9900,
        encoding: 'UTF8_ASCII',
        payload: KAM98_2A_CAPTURED_FIXTURE_29_DIGIT,
      })
      driver.ingestChunk(`${JSON.stringify(frameEnv)}\n`, 22_000)
      expect(driver.getSnapshot().analyzerFramesReceived).toBe(1)
      expect(driver.getSnapshot().lastAnalyzerFrameAtMs).toBe(22_000)
      expect(driver.getSnapshot().lastRawFramePayload).toBe(KAM98_2A_CAPTURED_FIXTURE_29_DIGIT)

      await driver.disconnect()
      expect(driver.getSnapshot().notificationsSubscribed).toBe(false)
    } finally {
      Object.defineProperty(window, 'isSecureContext', { configurable: true, value: origSecure })
      Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: origBluetooth })
    }
  })

  it('exposes createWebBluetoothEsp32Transport adhering to shared Esp32BleTransport contract', async () => {
    const txListeners = new Set<(evt: any) => void>()
    const written: string[] = []
    const callOrder: string[] = []
    const fakeRxChar = {
      writeValueWithResponse: vi.fn(async (bytes: Uint8Array) => {
        written.push(new TextDecoder().decode(bytes))
      }),
    }
    const fakeTxChar = {
      addEventListener: vi.fn((_evt: string, fn: any) => {
        callOrder.push('addListener')
        txListeners.add(fn)
      }),
      removeEventListener: vi.fn((_evt: string, fn: any) => txListeners.delete(fn)),
      startNotifications: vi.fn(async () => {
        callOrder.push('startNotifications')
      }),
    }
    const fakeService = {
      getCharacteristic: vi.fn(async (uuid: string) =>
        uuid === NUS_TX_CHAR_UUID ? fakeTxChar : fakeRxChar
      ),
    }
    const fakeDevice = {
      id: 'web-shared-1',
      name: 'DDFarm-EKOMILK',
      gatt: {
        connected: true,
        connect: vi.fn(async () => ({ getPrimaryService: vi.fn(async () => fakeService) })),
        disconnect: vi.fn(),
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }

    const transport = createWebBluetoothEsp32Transport({
      bluetooth: { requestDevice: vi.fn(async () => fakeDevice) },
    })

    const origSecure = window.isSecureContext
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false })
    try {
      await expect(transport.scanForBridges()).rejects.toThrow('WEB_BLUETOOTH_INSECURE_CONTEXT')
      Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })

      const discovered = await transport.scanForBridges()
      expect(discovered[0]?.name).toBe('DDFarm-EKOMILK')

      const chunks: string[] = []
      const unsub = transport.subscribeNotifications('web-shared-1', (chunk) => {
        chunks.push(typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk))
      })
      await transport.connect('web-shared-1')
      expect(callOrder.indexOf('addListener')).toBeLessThan(callOrder.indexOf('startNotifications'))

      // Guard bytes in pooled ArrayBuffer must NOT leak into decoded payload
      const raw = new TextEncoder().encode('OK\n')
      const pooled = new Uint8Array(raw.length + 8)
      pooled.fill(0x21)
      pooled.set(raw, 4)
      const view = new DataView(pooled.buffer, 4, raw.length)
      for (const fn of txListeners) fn({ target: { value: view } })
      expect(chunks).toEqual(['OK\n'])

      await expect(transport.sendCommand('web-shared-1', 'BAD_UART')).rejects.toThrow(
        'BLE_READ_ONLY_ANALYZER_UART'
      )
      await transport.sendCommand('web-shared-1', 'KEY|101|OK')
      expect(written).toEqual(['KEY|101|OK'])

      unsub()
      await transport.disconnect('web-shared-1')
    } finally {
      Object.defineProperty(window, 'isSecureContext', { configurable: true, value: origSecure })
    }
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

  it('shows verified live KAM98-2A channels (read-only Water/Protein) as auto-applied with no Use Analyzer Reading button', () => {
    const decoded = decodeKam98FixedWidthFrame(KAM98_2A_CAPTURED_FIXTURE_29_DIGIT, {
      requireMarkers: false,
      receivedAtMs: Date.now(),
    })
    const frame = decoded.frames[0]!

    mockHardware.value = buildBaseHardwareMock({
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
    expect(screen.getByText('LIVE • AUTO-APPLIED')).toBeTruthy()
    expect(screen.getByText('4.5%')).toBeTruthy()
    expect(screen.getByText('9.6%')).toBeTruthy()
    expect(screen.getByText('33.18')).toBeTruthy()
    expect(screen.getByText(/Water \(RO\)/)).toBeTruthy()
    expect(screen.getByText(/Protein \(RO\)/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Use Analyzer Reading/i })).toBeNull()
  })

  it('keeps UNREGISTERED_DEVICE preview and water diagnostic zero frames read-only without any apply button', () => {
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
    expect(screen.queryByRole('button', { name: /Use Analyzer Reading/i })).toBeNull()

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
    expect(screen.getByText('DIAGNOSTIC ONLY')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Use Analyzer Reading/i })).toBeNull()
  })

  it('shows RS232 diagnostics counters and waiting hint when BLE is connected with no analyzer frames', () => {
    mockHardware.value = buildBaseHardwareMock({
      esp32GatewayState: {
        status: 'CONNECTED',
        deviceId: 'ble-id-4',
        bridgeDeviceId: 'DFARM-ESP32-3076F592AE50',
        deviceName: 'DDFarm-EKOMILK',
        modelTarget: 'MILKANA_KAM98_2A',
        firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.1.0-keypad',
        rssiDbm: -58,
        trustStatus: 'VERIFIED_REGISTERED',
        reconnectAttempts: 0,
        acceptedPackets: 3,
        rejectedPackets: 0,
        crcFailureCount: 0,
        lastRawFrameStatus: null,
        lastError: null,
        isSupported: true,
        isSecureContext: true,
        unsupportedReason: null,
        latestFrame: null,
        latestSuitability: null,
        diagnosticPreview: null,
        lastRejectedFrameReason: null,
      },
    })

    render(<MeasurementPanel />)
    expect(screen.getByText(/DFARM-ESP32-3076F592AE50/)).toBeTruthy()
    expect(screen.getByText(/RX OK:/)).toBeTruthy()
    expect(screen.getByText(/Frames:/)).toBeTruthy()
    expect(screen.getByText(/heartbeats\/diagnostics/i)).toBeTruthy()
    expect(screen.getByText(/waiting for EKOMILK RS232 data/i)).toBeTruthy()
    expect(screen.getByText(/bytes=0/i)).toBeTruthy()
  })

  it('tracks analyzerFramesReceived separately from heartbeats and accepts low FAT values below 3%', async () => {
    const driver = new Esp32BleGatewayDriver()
    driver.updateTrustContext({
      activeOrganizationId: 'org-1',
      activeCenterId: 'center-1',
      registeredDevices: [
        {
          deviceId: 'DFARM-ESP32-3076F592AE50',
          organizationId: 'org-1',
          centerId: 'center-1',
          revoked: false,
          paired: true,
        },
      ],
    })

    const hb = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'HEARTBEAT',
      bridgeDeviceId: 'DFARM-ESP32-3076F592AE50',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 1,
      sentAtMs: 1000,
      encoding: 'UTF8_ASCII',
      payload: 'OK',
    })
    driver.ingestChunk(`${JSON.stringify(hb)}\n`, 10_000)
    expect(driver.getSnapshot().acceptedPackets).toBe(1)
    expect(driver.getSnapshot().analyzerFramesReceived).toBe(0)

    // FAT=012 (1.2%), SNF=0082 (8.2%), CLR=02800 (28.00), Water=000 (0.0%), Protein=000 (0.00%)
    const lowFatEnv = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'RAW_SERIAL_FRAME',
      bridgeDeviceId: 'DFARM-ESP32-3076F592AE50',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 2,
      sentAtMs: 2000,
      encoding: 'UTF8_ASCII',
      payload: '01200820280000000000000000000',
    })
    driver.ingestChunk(`${JSON.stringify(lowFatEnv)}\n`, 11_000)
    expect(driver.getSnapshot().acceptedPackets).toBe(2)
    expect(driver.getSnapshot().analyzerFramesReceived).toBe(1)
    expect(driver.getSnapshot().latestFrame?.channels.fat.value).toBe(1.2)
    expect(driver.getSnapshot().latestSuitability?.suitableForCollection).toBe(true)

    const serialAnalyzer = new MilkAnalyzerDriver()
    const parsedSerial = serialAnalyzer.parseFrame('FAT=00.80 SNF=08.10 CLR=28.00')
    expect(parsedSerial?.fat).toBe(0.8)
    expect(parsedSerial?.isBiologicallyValid).toBe(true)

    const sm = new CollectionStateMachine()
    sm.matchCustomer(
      {
        id: 'cust-1',
        fullName: 'Test Farmer',
        customerCode: 'F-01',
        farmerCode: 'F-01',
        mobileNumber: '9999999999',
        village: 'Test',
        status: 'ACTIVE',
        walletBalance: 0,
        permittedCategories: ['COW', 'BUFFALO'],
      } as any,
      'MANUAL_SEARCH'
    )
    const acceptedLowFat = await sm.handleAnalyzerReading(0.5, 8.2, 28.0)
    expect(acceptedLowFat).toBe(true)

    const cowCheck = validateMeasurementCaptureAgainstConfig({
      config: {
        fatEnabled: true,
        fatRequired: true,
        snfEnabled: true,
        snfRequired: true,
        degreeEnabled: false,
        degreeRequired: false,
        fatMin: null,
        fatMax: null,
        snfMin: null,
        snfMax: null,
        degreeMin: 15,
        degreeMax: 45,
      },
      milkCategory: 'COW',
      weightLiters: 5,
      fatPercentage: 0.5,
      snfPercentage: 8.2,
    })
    expect(cowCheck.isValid).toBe(true)

    const buffaloCheck = validateMeasurementCaptureAgainstConfig({
      config: {
        fatEnabled: true,
        fatRequired: true,
        snfEnabled: true,
        snfRequired: true,
        degreeEnabled: false,
        degreeRequired: false,
        fatMin: null,
        fatMax: null,
        snfMin: null,
        snfMax: null,
        degreeMin: 15,
        degreeMax: 45,
      },
      milkCategory: 'BUFFALO',
      weightLiters: 5,
      fatPercentage: 2.1,
      snfPercentage: 8.4,
    })
    expect(buffaloCheck.isValid).toBe(true)

    mockHardware.value = buildBaseHardwareMock({
      measurements: {
        milkCategory: 'BUFFALO',
        fat: 1.5,
        snf: 8.4,
        clrDensity: 28.0,
        temperatureCelsius: null,
        weightLiters: 5,
        analyzerConnected: true,
        scaleConnected: false,
        scaleStable: true,
        opticalLactometerOk: false,
        readingsValid: true,
        validationErrors: [],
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
        fatMin: null,
        fatMax: null,
      },
      esp32GatewayState: driver.getSnapshot(),
    })
    render(<MeasurementPanel />)
    expect(screen.getByText('Within Bounds')).toBeTruthy()
    expect(screen.queryByText('Out of Bounds')).toBeNull()
  })

  it('tracks notification events, bytes, heartbeats, raw envelopes, invalid JSON, multiple envelopes per batch, RAW_CAPTURE_UNDECODED, and pipeline Cases 1-5', () => {
    const diagDriver = new Esp32BleGatewayDriver()
    diagDriver.updateTrustContext({
      activeOrganizationId: 'org-1',
      activeCenterId: 'center-1',
      registeredDevices: [
        {
          deviceId: 'DFARM-ESP32-112233445566',
          organizationId: 'org-1',
          centerId: 'center-1',
          revoked: false,
          paired: true,
        },
      ],
    })

    // Case: Disconnected
    expect(classifyEsp32PipelineStage(diagDriver.getSnapshot()).code).toBe('DISCONNECTED')

    // Send invalid JSON + valid HEARTBEAT + valid RAW_SERIAL_FRAME in ONE notification batch
    const hb = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'HEARTBEAT',
      bridgeDeviceId: 'DFARM-ESP32-112233445566',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 1,
      sentAtMs: 1000,
      encoding: 'UTF8_ASCII',
      payload: 'OK',
    })
    const undecodableRaw = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'RAW_SERIAL_FRAME',
      bridgeDeviceId: 'DFARM-ESP32-112233445566',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 2,
      sentAtMs: 2000,
      encoding: 'UTF8_ASCII',
      payload: '12345', // Not 29 digits -> must stay RAW_CAPTURE_UNDECODED
    })
    const validRaw = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'RAW_SERIAL_FRAME',
      bridgeDeviceId: 'DFARM-ESP32-112233445566',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 3,
      sentAtMs: 3000,
      encoding: 'UTF8_ASCII',
      payload: KAM98_2A_CAPTURED_FIXTURE_29_DIGIT,
    })

    // Case: Connected with 0 notifications / 0 bytes
    expect(
      classifyEsp32PipelineStage({
        status: 'CONNECTED',
        notificationsSubscribed: true,
        notificationEventCount: 0,
        receivedByteCount: 0,
        acceptedPackets: 0,
        rejectedPackets: 0,
      }).code
    ).toBe('BLE_NO_NOTIFICATIONS')

    // Case: Clean HEARTBEAT only, 0 errors, 0 RAW_SERIAL_FRAME
    expect(
      classifyEsp32PipelineStage({
        status: 'CONNECTED',
        notificationsSubscribed: true,
        notificationEventCount: 2,
        receivedByteCount: 220,
        heartbeatCount: 1,
        rawSerialFrameCount: 0,
        acceptedPackets: 1,
        rejectedPackets: 0,
        invalidJsonCount: 0,
        crcFailureCount: 0,
      }).code
    ).toBe('HEARTBEAT_ONLY_NO_RAW_FRAME')

    const batch1 = `{broken-json\n${JSON.stringify(hb)}\n`
    diagDriver.ingestChunk(new TextEncoder().encode(batch1), 10_000)
    let snap = diagDriver.getSnapshot()
    expect(snap.invalidJsonCount).toBe(1)
    expect(snap.heartbeatCount).toBe(1)
    expect(snap.rawSerialFrameCount).toBe(0)
    expect(snap.receivedByteCount).toBe(new TextEncoder().encode(batch1).byteLength)
    expect(classifyEsp32PipelineStage(snap).code).toBe('INVALID_ENVELOPE_OR_CRC')

    // Undecodable RAW_SERIAL_FRAME must preserve raw payload and flag RAW_CAPTURE_UNDECODED
    diagDriver.ingestChunk(`${JSON.stringify(undecodableRaw)}\n`, 11_000)
    snap = diagDriver.getSnapshot()
    expect(snap.rawSerialFrameCount).toBe(1)
    expect(snap.analyzerFramesReceived).toBe(0)
    expect(snap.lastRawFramePayload).toBe('12345')
    expect(snap.lastDecoderStatus).toBe('RAW_CAPTURE_UNDECODED')
    expect(snap.lastRawFrameStatus).toBe('RAW_CAPTURE_UNDECODED')
    expect(classifyEsp32PipelineStage(snap).code).toBe('RAW_CAPTURE_UNDECODED')

    // Unregistered CRC-valid RAW_SERIAL_FRAME preserves raw payload without trusting
    const unregRaw = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'RAW_SERIAL_FRAME',
      bridgeDeviceId: 'dfarm-esp32-998877665544',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 1,
      sentAtMs: 4000,
      encoding: 'UTF8_ASCII',
      payload: KAM98_2A_CAPTURED_FIXTURE_29_DIGIT,
    })
    diagDriver.ingestChunk(`${JSON.stringify(unregRaw)}\n`, 12_000)
    snap = diagDriver.getSnapshot()
    expect(snap.lastRawFramePayload).toBe(KAM98_2A_CAPTURED_FIXTURE_29_DIGIT)
    expect(snap.rawSerialFrameCount).toBe(2)
    expect(snap.analyzerFramesReceived).toBe(0)
    expect(snap.trustStatus).toBe('UNREGISTERED_DEVICE')
    expect(classifyEsp32PipelineStage(snap).code).toBe('UNREGISTERED_RAW_PREVIEW')

    // Valid oversized line followed by valid short envelope must NOT drop the valid short envelope
    const mixedBatch = `${'X'.repeat(17000)}\n${JSON.stringify(validRaw)}\n`
    diagDriver.ingestChunk(mixedBatch, 13_000)
    snap = diagDriver.getSnapshot()
    expect(snap.analyzerFramesReceived).toBe(1)
    expect(snap.lastDecoderStatus).toBe('DECODED_OK')
    expect(snap.lastRawFramePayload).toBe(KAM98_2A_CAPTURED_FIXTURE_29_DIGIT)
    expect(snap.lastEnvelopeMsgType).toBe('RAW_SERIAL_FRAME')
    expect(snap.lastEnvelopeCrcValid).toBe(true)
    expect(classifyEsp32PipelineStage(snap, { appliedToMeasurements: false }).code).toBe('DECODED_NOT_APPLIED')
    expect(classifyEsp32PipelineStage(snap, { appliedToMeasurements: true }).code).toBe('LIVE_APPLIED')
  })

  it('shows ESP32 BLE diagnostics to non-admin operators in DeviceDiagnostics and keeps ReconnectWizard BLE distinct from Web Serial', () => {
    const bleDevice = {
      id: 'DF-ESP32-BLE-001',
      name: 'EKOMILK KAM98-2A (ESP32 BLE)',
      category: 'MILK_ANALYZER' as const,
      connectionType: 'WEB_BLUETOOTH' as const,
      status: 'CONNECTED' as const,
      portOrEndpoint: 'BLE NUS (DDFarm-EKOMILK)',
      baudRate: 2400,
      lastPing: '',
      errorMessage: null,
    }
    mockHardware.value = buildBaseHardwareMock({
      devices: [bleDevice],
      esp32GatewayState: {
        status: 'CONNECTED',
        deviceId: 'ble-1',
        bridgeDeviceId: 'DFARM-ESP32-112233445566',
        deviceName: 'DDFarm-EKOMILK',
        modelTarget: 'MILKANA_KAM98_2A',
        firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.2.0',
        rssiDbm: -55,
        trustStatus: 'VERIFIED_REGISTERED',
        notificationsSubscribed: true,
        notificationEventCount: 5,
        receivedByteCount: 412,
        heartbeatCount: 2,
        rawSerialFrameCount: 0,
        invalidJsonCount: 0,
        lastReceivedAtMs: Date.now(),
        lastHeartbeatAtMs: Date.now(),
        lastAnalyzerFrameAtMs: null,
        lastSequence: 1002,
        reconnectAttempts: 0,
        acceptedPackets: 2,
        analyzerFramesReceived: 0,
        rejectedPackets: 0,
        crcFailureCount: 0,
        lastEnvelopeJson: '{"v":1,"msgType":"HEARTBEAT"}',
        lastEnvelopeMsgType: 'HEARTBEAT',
        lastEnvelopeCrcValid: true,
        lastDecoderStatus: 'AWAITING_FRAME',
        lastRawFrameStatus: null,
        lastRawFramePayload: null,
        lastError: null,
        isSupported: true,
        isSecureContext: true,
        unsupportedReason: null,
        rxCharacteristicReady: true,
        keypadState: { status: 'IDLE', pending: false, lastKey: null, lastCommandId: null, lastAckAtMs: null, lastError: null },
        latestFrame: null,
        latestSuitability: null,
        diagnosticPreview: null,
        lastRejectedFrameReason: null,
      },
    })

    render(<DeviceDiagnostics />)
    expect(screen.getByText(/ESP32 BLE Bridge Diagnostics — DDFarm-EKOMILK/i)).toBeTruthy()
    expect(screen.getByText(/TX Notify: SUBSCRIBED/i)).toBeTruthy()
    expect(screen.getByText(/Cases 1–3 — Heartbeat Only/i)).toBeTruthy()
    expect(screen.queryByText(/Invalid Date/i)).toBeNull()
    expect(screen.getByText(/Ping: Never/i)).toBeTruthy()
    // Non-admin operator must NOT see keypad controls
    expect(screen.queryByText(/EKOMILK KAM98-2A BLE Keypad Control/i)).toBeNull()

    cleanup()

    render(
      <ReconnectWizard
        device={bleDevice}
        isOpen={true}
        onClose={vi.fn()}
        onDeviceRefreshed={vi.fn()}
      />
    )
    expect(screen.getByText(/separate from Direct Analyzer Web Serial/i)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Disconnect ESP32 BLE/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Connect Serial Port/i })).toBeNull()
    expect(screen.queryByText(/Operator-Verified Serial Baud Rate/i)).toBeNull()
  })
})
