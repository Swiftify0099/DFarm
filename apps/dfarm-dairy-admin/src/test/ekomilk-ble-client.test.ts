// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { ESP32_NORDIC_UART_PROFILE, signEsp32BridgeEnvelope } from '@dfarm/shared-types'
import { AdminEkomilkBleClient } from '@/utils/ekomilkBleClient'

function createFakeChar(options?: {
  notifyFails?: boolean
  write?: boolean
  writeWithoutResponse?: boolean
  omitProperties?: boolean
}) {
  const listeners = new Map<string, Set<(...args: any[]) => void>>()
  const char: any = {
    value: null as DataView | null,
    properties: options?.omitProperties
      ? undefined
      : {
          notify: true,
          write: options?.write ?? true,
          writeWithoutResponse: options?.writeWithoutResponse ?? false,
        },
    addEventListener: vi.fn((type: string, fn: (...args: any[]) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    }),
    removeEventListener: vi.fn((type: string, fn: (...args: any[]) => void) => {
      listeners.get(type)?.delete(fn)
    }),
    startNotifications: vi.fn(async () => {
      if (options?.notifyFails) throw new Error('CCCD subscribe rejected')
    }),
    writeValueWithResponse: vi.fn(async () => {}),
    emitValue(text: string) {
      const encoded = new TextEncoder().encode(text)
      char.value = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength)
      for (const fn of listeners.get('characteristicvaluechanged') ?? []) {
        fn({ target: char })
      }
    },
  }
  return char
}

function installMockBluetooth(config: {
  txChar?: ReturnType<typeof createFakeChar>
  rxChar?: ReturnType<typeof createFakeChar> | null
  rxThrows?: boolean
  txThrows?: boolean
}) {
  const listeners = new Map<string, Set<(...args: any[]) => void>>()
  const txChar = config.txChar ?? createFakeChar()
  const rxChar = config.rxChar === undefined ? createFakeChar() : config.rxChar

  const service = {
    getCharacteristic: vi.fn(async (uuid: string) => {
      if (uuid === ESP32_NORDIC_UART_PROFILE.txCharacteristicUuid) {
        if (config.txThrows) throw new Error('TX missing')
        return txChar
      }
      if (uuid === ESP32_NORDIC_UART_PROFILE.rxCharacteristicUuid) {
        if (config.rxThrows || !rxChar) throw new Error('RX characteristic not found')
        return rxChar
      }
      throw new Error(`Unexpected characteristic ${uuid}`)
    }),
  }

  const gatt = {
    connected: true,
    connect: vi.fn(async () => {
      gatt.connected = true
      return {
        getPrimaryService: vi.fn(async () => service),
      }
    }),
    disconnect: vi.fn(() => {
      gatt.connected = false
    }),
  }

  const device = {
    name: 'DDFarm-EKOMILK',
    gatt,
    addEventListener: vi.fn((type: string, fn: (...args: any[]) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    }),
    removeEventListener: vi.fn((type: string, fn: (...args: any[]) => void) => {
      listeners.get(type)?.delete(fn)
    }),
    fireDisconnect() {
      gatt.connected = false
      for (const fn of listeners.get('gattserverdisconnected') ?? []) fn()
    },
  }

  Object.defineProperty(window, 'isSecureContext', {
    configurable: true,
    value: true,
  })
  Object.defineProperty(navigator, 'bluetooth', {
    configurable: true,
    value: {
      requestDevice: vi.fn(async () => device),
    },
  })

  return { device, gatt, txChar, rxChar }
}

function sendSignedEnvelope(
  txChar: ReturnType<typeof createFakeChar>,
  fields: {
    bridgeDeviceId: string
    sequence: number
    msgType?: 'HEARTBEAT' | 'DIAGNOSTICS'
    payload?: string
    firmwareVersion?: string
  }
) {
  const env = signEsp32BridgeEnvelope({
    v: 1,
    msgType: fields.msgType ?? 'HEARTBEAT',
    bridgeDeviceId: fields.bridgeDeviceId,
    sourceHardware: 'EKOMILK_RS232_MAX3232',
    sequence: fields.sequence,
    sentAtMs: 1000 + fields.sequence,
    encoding: 'UTF8_ASCII',
    payload: fields.payload ?? 'OK',
    firmwareVersion: fields.firmwareVersion ?? 'dfarm-ekomilk-kam98-ble-1.2.0',
  })
  txChar.emitValue(`${JSON.stringify(env)}\n`)
}

describe('AdminEkomilkBleClient — Strict GATT / TX / RX / Identity / Reconnect Behavior', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('never reports CONNECTED when RX characteristic is missing, sets CONNECTED_NO_RX, and rejects writes with BLE_RX_NOT_READY', async () => {
    const { txChar } = installMockBluetooth({ rxThrows: true })
    const client = new AdminEkomilkBleClient()
    const ok = await client.connect()
    expect(ok).toBe(false)

    const snap = client.getSnapshot()
    expect(snap.connectionState).toBe('CONNECTED_NO_RX')
    expect(snap.connectionState).not.toBe('CONNECTED')
    expect(snap.gattConnected).toBe(true)
    expect(snap.txReady).toBe(true)
    expect(snap.rxReady).toBe(false)
    expect(snap.rxError).toContain('BLE_RX_NOT_READY')

    await expect(client.requestCalibrationNonce()).rejects.toThrow(/BLE_RX_NOT_READY/)
    const keyRes = await client.sendKeypadCommand('MODE')
    expect(keyRes.ok).toBe(false)

    // Still receives TX diagnostic identity while in read-only CONNECTED_NO_RX state
    client.updateTrustContext({
      activeOrganizationId: 'org-1',
      activeCenterId: 'ctr-1',
      registeredDevices: [
        {
          deviceId: 'DFARM-ESP32-AABBCCDDEEFF',
          organizationId: 'org-1',
          centerId: 'ctr-1',
          revoked: false,
          paired: true,
        },
      ],
    })
    sendSignedEnvelope(txChar, { bridgeDeviceId: 'DFARM-ESP32-AABBCCDDEEFF', sequence: 1 })
    expect(client.getSnapshot().bridgeDeviceId).toBe('DFARM-ESP32-AABBCCDDEEFF')
    expect(client.getSnapshot().trustStatus).toBe('VERIFIED_REGISTERED')
  })

  it('treats RX characteristic without write or writeWithoutResponse properties as BLE_RX_NOT_READY', async () => {
    installMockBluetooth({ rxChar: createFakeChar({ write: false, writeWithoutResponse: false }) })
    const client = new AdminEkomilkBleClient()
    const ok = await client.connect()
    expect(ok).toBe(false)
    expect(client.getSnapshot().connectionState).toBe('CONNECTED_NO_RX')
    expect(client.getSnapshot().rxReady).toBe(false)
    expect(client.getSnapshot().rxError).toContain('BLE_RX_NOT_READY')
  })

  it('fails closed with ERROR and txReady=false when TX notifications cannot start', async () => {
    const txChar = createFakeChar({ notifyFails: true })
    installMockBluetooth({ txChar })
    const client = new AdminEkomilkBleClient()
    const ok = await client.connect()
    expect(ok).toBe(false)
    const snap = client.getSnapshot()
    expect(snap.connectionState).toBe('ERROR')
    expect(snap.gattConnected).toBe(false)
    expect(snap.txReady).toBe(false)
    expect(snap.rxReady).toBe(false)
    expect(snap.txError).toContain('CCCD subscribe rejected')
  })

  it('sets CONNECTED when GATT, TX notify, and writable RX are all ready, and clears cached nonce on disconnect/reconnect', async () => {
    const { device, txChar } = installMockBluetooth({ rxChar: createFakeChar({ write: true }) })
    const client = new AdminEkomilkBleClient()
    client.updateTrustContext({
      activeOrganizationId: 'org-1',
      activeCenterId: 'ctr-1',
      registeredDevices: [
        {
          deviceId: 'DFARM-ESP32-AABBCCDDEEFF',
          organizationId: 'org-1',
          centerId: 'ctr-1',
          revoked: false,
          paired: true,
        },
      ],
    })

    const ok = await client.connect()
    expect(ok).toBe(true)
    expect(client.getSnapshot().connectionState).toBe('CONNECTED')
    expect(client.getSnapshot().gattConnected).toBe(true)
    expect(client.getSnapshot().txReady).toBe(true)
    expect(client.getSnapshot().rxReady).toBe(true)

    sendSignedEnvelope(txChar, {
      bridgeDeviceId: 'DFARM-ESP32-AABBCCDDEEFF',
      sequence: 1,
      msgType: 'DIAGNOSTICS',
      payload: 'CAP|KAM98_RX_RO,KEYPAD_GPIO_25_26_27_32,CAL_TICKET_V1_MBEDTLS_GCM|keypad-v2',
    })
    expect(client.getSnapshot().reportedCapabilities).toContain('CAL_TICKET_V1_MBEDTLS_GCM')

    const noncePromise = client.requestCalibrationNonce(1500)
    sendSignedEnvelope(txChar, {
      bridgeDeviceId: 'DFARM-ESP32-AABBCCDDEEFF',
      sequence: 2,
      msgType: 'DIAGNOSTICS',
      payload: 'CAL_NONCE|0123456789ABCDEF0123456789ABCDEF|0|A1B2C3D4|CAL_TICKET_V1',
    })
    const nonce = await noncePromise
    expect(nonce.keyId).toBe('A1B2C3D4')
    expect(client.getSnapshot().lastCalNonce?.keyId).toBe('A1B2C3D4')

    // Unexpected drop clears nonce, trust, and identity
    device.fireDisconnect()
    const dropped = client.getSnapshot()
    expect(dropped.connectionState).toBe('DISCONNECTED')
    expect(dropped.gattConnected).toBe(false)
    expect(dropped.txReady).toBe(false)
    expect(dropped.rxReady).toBe(false)
    expect(dropped.lastCalNonce).toBeNull()
    expect(dropped.bridgeDeviceId).toBeNull()
    expect(dropped.trustStatus).toBe('UNVERIFIED')

    // Reconnect restores CONNECTED cleanly
    const reconnected = await client.reconnect()
    expect(reconnected).toBe(true)
    expect(client.getSnapshot().connectionState).toBe('CONNECTED')
    expect(client.getSnapshot().lastCalNonce).toBeNull()

    await client.disconnect()
    expect(client.getSnapshot().connectionState).toBe('DISCONNECTED')
    expect(await client.reconnect()).toBe(false)
  })

  it('captures trustRejectionReason on unregistered bridge envelopes', async () => {
    const { txChar } = installMockBluetooth({})
    const client = new AdminEkomilkBleClient()
    client.updateTrustContext({
      activeOrganizationId: 'org-1',
      activeCenterId: 'ctr-1',
      registeredDevices: [
        {
          deviceId: 'DFARM-ESP32-111111111111',
          organizationId: 'org-1',
          centerId: 'ctr-1',
          revoked: false,
          paired: true,
        },
      ],
    })
    await client.connect()
    sendSignedEnvelope(txChar, { bridgeDeviceId: 'DFARM-ESP32-222222222222', sequence: 1 })
    const snap = client.getSnapshot()
    expect(snap.bridgeDeviceId).toBe('DFARM-ESP32-222222222222')
    expect(snap.trustStatus).toBe('UNREGISTERED_DEVICE')
    expect(snap.trustRejectionReason).toContain('not registered')
  })
})
