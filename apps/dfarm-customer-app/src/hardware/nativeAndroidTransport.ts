/**
 * D6.1 / Phase 9 — Native Android Hardware Transport Bridge (TypeScript Client Contract)
 *
 * Connects React Native JS orchestrators to `DfarmHardwareTransportModule` (Kotlin)
 * when running on Android, including the full BLE GATT notification subscription
 * lifecycle (`dfarmBleDataFrame` & `dfarmHardwareState`), base64-to-Uint8Array decoding,
 * duplicate-subscription prevention, and cleanup.
 *
 * Fails closed cleanly with structured error codes when running on Web/Node/unlinked
 * runtimes without fabricating availability or using Classic SPP for analyzer traffic.
 */
import {
  ESP32_NORDIC_UART_PROFILE,
  type Esp32BleDiscoveredDevice,
  type Esp32BleTransport,
} from '../../../../packages/shared-types/src/hardware/esp32Bridge';
import { isValidKeypadBleCommand } from '../../../../packages/shared-types/src/hardware/ekomilkKeypad';

export interface NativeTransportCapabilityReport {
  bleNativeModuleAvailable: boolean;
  usbSerialNativeModuleAvailable: boolean;
  bluetoothPrinterNativeModuleAvailable: boolean;
  bluetoothEnabled: boolean;
  hasBleScanPermission: boolean;
  hasBleConnectPermission: boolean;
  hasLocationPermission?: boolean;
  bleNotificationsSubscribed?: boolean;
  verifiedOnPhysicalHardware: boolean;
  activeBleAddress: string | null;
  bleRxWriteAvailable?: boolean;
}

export interface BlePermissionRequestResult {
  granted: boolean;
  scanGranted: boolean;
  connectGranted: boolean;
  locationGranted?: boolean;
  error?: string;
}

export interface UsbSerialDeviceDescriptor {
  deviceId: number;
  vendorId: number;
  productId: number;
  deviceName: string;
  interfaceCount: number;
  hasPermission: boolean;
}

export interface BleScanDeviceDescriptor {
  address: string;
  name: string;
  rssi: number;
  serviceUuids?: string[];
}

export interface BleDataFrameEvent {
  address: string;
  bytes: Uint8Array;
  rawBase64: string;
}

export interface BleHardwareStateEvent {
  state:
    | 'CONNECTING'
    | 'DISCOVERING_SERVICES'
    | 'NOTIFICATIONS_READY'
    | 'CONNECTED'
    | 'DISCONNECTED'
    | 'ERROR'
    | 'MTU_CHANGED'
    | string;
  address: string;
  status?: number;
  mtu?: number;
  notificationsSubscribed?: boolean;
  rxCharacteristicAvailable?: boolean;
}

export interface BleEventEmitterLike {
  addListener(
    eventName: string,
    listener: (payload: any) => void
  ): { remove: () => void };
}

export interface NativeHardwareTransportDriver {
  isLinked(): boolean;
  getCapabilities(): Promise<NativeTransportCapabilityReport>;
  requestBlePermissions?(): Promise<BlePermissionRequestResult>;
  listUsbSerialDevices(requestPermissionForDeviceId?: number): Promise<UsbSerialDeviceDescriptor[]>;
  scanBleGattDevices(timeoutMs?: number): Promise<BleScanDeviceDescriptor[]>;
  connectBleGattDevice(
    address: string,
    serviceUuid: string,
    txCharUuid: string,
    rxCharUuid?: string
  ): Promise<{
    connected: boolean;
    address: string;
    notificationsSubscribed?: boolean;
    rxCharacteristicAvailable?: boolean;
  }>;
  writeBleGattRx?(
    base64Payload: string
  ): Promise<{ written: boolean; status?: number; bytesWritten?: number }>;
  disconnectBleDevice(): Promise<boolean>;
  subscribeBleEvents(handlers: {
    onDataFrame: (evt: BleDataFrameEvent) => void;
    onStateChange?: (evt: BleHardwareStateEvent) => void;
  }): () => void;
  printEscPosBluetooth(
    address: string,
    base64EscPosPayload: string
  ): Promise<{ printed: boolean; bytesWritten: number; verifiedOnPhysicalHardware: boolean }>;
}

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Dependency-free Base64 encoder that works identically in Hermes, V8, Node, and Jest.
 */
export function encodeBytesToBase64(bytes: Uint8Array): string {
  if (!bytes || bytes.length === 0) return '';
  if (typeof btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]! & 0xff);
    }
    return btoa(binary);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i] ?? 0;
    const b2 = bytes[i + 1] ?? 0;
    const b3 = bytes[i + 2] ?? 0;
    const triple = (b1 << 16) | (b2 << 8) | b3;
    out += BASE64_ALPHABET.charAt((triple >> 18) & 0x3f);
    out += BASE64_ALPHABET.charAt((triple >> 12) & 0x3f);
    out += i + 1 < bytes.length ? BASE64_ALPHABET.charAt((triple >> 6) & 0x3f) : '=';
    out += i + 2 < bytes.length ? BASE64_ALPHABET.charAt(triple & 0x3f) : '=';
  }
  return out;
}

function encodeUtf8Bytes(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    out[i] = text.charCodeAt(i) & 0xff;
  }
  return out;
}

/**
 * Dependency-free Base64 decoder that works identically in Hermes, V8, Node, and Jest.
 */
export function decodeBase64ToBytes(base64Input: string): Uint8Array {
  const clean = base64Input.replace(/[^A-Za-z0-9+/=]/g, '');
  if (!clean) return new Uint8Array(0);

  if (typeof atob === 'function') {
    const binary = atob(clean);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i) & 0xff;
    }
    return out;
  }

  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const outputLen = Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
  const out = new Uint8Array(outputLen);
  let outIdx = 0;

  for (let i = 0; i < clean.length; i += 4) {
    const c1 = BASE64_ALPHABET.indexOf(clean.charAt(i));
    const c2 = BASE64_ALPHABET.indexOf(clean.charAt(i + 1));
    const ch3 = clean.charAt(i + 2);
    const ch4 = clean.charAt(i + 3);
    const c3 = ch3 === '=' ? 0 : BASE64_ALPHABET.indexOf(ch3);
    const c4 = ch4 === '=' ? 0 : BASE64_ALPHABET.indexOf(ch4);
    if (c1 < 0 || c2 < 0 || c3 < 0 || c4 < 0) {
      throw new Error('INVALID_BASE64_BLE_PAYLOAD');
    }
    const triple = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
    if (outIdx < outputLen) out[outIdx++] = (triple >> 16) & 0xff;
    if (ch3 !== '=' && outIdx < outputLen) out[outIdx++] = (triple >> 8) & 0xff;
    if (ch4 !== '=' && outIdx < outputLen) out[outIdx++] = triple & 0xff;
  }

  return out;
}

function resolveReactNativeRuntime(): {
  module: any | null;
  NativeEventEmitter: any | null;
  PermissionsAndroid: any | null;
  Platform: { OS?: string; Version?: number | string } | null;
} {
  try {
    // Only resolve in React Native runtime when NativeModules exists; never fail in Node/Web Jest.
    if (typeof navigator !== 'undefined' && navigator.product === 'ReactNative') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const rn = require('react-native');
      return {
        module: rn?.NativeModules?.DfarmHardwareTransport ?? null,
        NativeEventEmitter: rn?.NativeEventEmitter ?? null,
        PermissionsAndroid: rn?.PermissionsAndroid ?? null,
        Platform: rn?.Platform ?? null,
      };
    }
  } catch {
    // Fall through cleanly when react-native is not loaded (Web/Jest)
  }
  return { module: null, NativeEventEmitter: null, PermissionsAndroid: null, Platform: null };
}

export class AndroidNativeHardwareTransport implements NativeHardwareTransportDriver {
  private emitterInstance: BleEventEmitterLike | null = null;
  private activeEmitterCleanup: (() => void) | null = null;

  constructor(
    private readonly nativeModuleOverride?: any,
    private readonly eventEmitterOverride?: BleEventEmitterLike | null,
    private readonly permissionRequesterOverride?: () => Promise<BlePermissionRequestResult>
  ) {}

  private getModule(): any | null {
    return this.nativeModuleOverride !== undefined
      ? this.nativeModuleOverride
      : resolveReactNativeRuntime().module;
  }

  private getEventEmitter(): BleEventEmitterLike | null {
    if (this.eventEmitterOverride !== undefined) {
      return this.eventEmitterOverride;
    }
    if (this.emitterInstance) {
      return this.emitterInstance;
    }
    const runtime = resolveReactNativeRuntime();
    const mod = this.getModule();
    if (mod && typeof runtime.NativeEventEmitter === 'function') {
      this.emitterInstance = new runtime.NativeEventEmitter(mod);
      return this.emitterInstance;
    }
    return null;
  }

  public isLinked(): boolean {
    const mod = this.getModule();
    return Boolean(mod && typeof mod.getTransportCapabilities === 'function');
  }

  public async getCapabilities(): Promise<NativeTransportCapabilityReport> {
    const mod = this.getModule();
    if (!mod) {
      const hasWebBle =
        typeof navigator !== 'undefined' &&
        Boolean((navigator as unknown as { bluetooth?: unknown }).bluetooth);
      return {
        bleNativeModuleAvailable: hasWebBle,
        usbSerialNativeModuleAvailable: false,
        bluetoothPrinterNativeModuleAvailable: false,
        bluetoothEnabled: false,
        hasBleScanPermission: false,
        hasBleConnectPermission: false,
        verifiedOnPhysicalHardware: false,
        activeBleAddress: null,
      };
    }
    return mod.getTransportCapabilities();
  }

  public async listUsbSerialDevices(
    requestPermissionForDeviceId = -1
  ): Promise<UsbSerialDeviceDescriptor[]> {
    const mod = this.getModule();
    if (!mod) {
      throw new Error('NATIVE_TRANSPORT_UNAVAILABLE: DfarmHardwareTransport native module is not linked.');
    }
    return mod.listUsbSerialDevices(requestPermissionForDeviceId);
  }

  public async scanBleGattDevices(timeoutMs = 5000): Promise<BleScanDeviceDescriptor[]> {
    const mod = this.getModule();
    if (!mod) {
      throw new Error('NATIVE_TRANSPORT_UNAVAILABLE: DfarmHardwareTransport native module is not linked.');
    }
    return mod.scanBleGattDevices(timeoutMs);
  }

  public async requestBlePermissions(): Promise<BlePermissionRequestResult> {
    if (this.permissionRequesterOverride) {
      return this.permissionRequesterOverride();
    }

    const caps = await this.getCapabilities().catch(() => null);
    if (caps && caps.hasBleScanPermission && caps.hasBleConnectPermission) {
      return {
        granted: true,
        scanGranted: true,
        connectGranted: true,
        locationGranted: caps.hasLocationPermission,
      };
    }

    const runtime = resolveReactNativeRuntime();
    const PermissionsAndroid = runtime.PermissionsAndroid;
    const os = runtime.Platform?.OS;
    const apiLevel = Number(runtime.Platform?.Version ?? 0);

    if (os !== 'android' || !PermissionsAndroid?.requestMultiple) {
      if (caps) {
        return {
          granted: caps.hasBleScanPermission && caps.hasBleConnectPermission,
          scanGranted: caps.hasBleScanPermission,
          connectGranted: caps.hasBleConnectPermission,
          locationGranted: caps.hasLocationPermission,
          error:
            caps.hasBleScanPermission && caps.hasBleConnectPermission
              ? undefined
              : 'PERMISSION_DENIED: Bluetooth runtime permissions are not granted.',
        };
      }
      return {
        granted: false,
        scanGranted: false,
        connectGranted: false,
        error: 'PERMISSION_API_UNAVAILABLE: Android PermissionsAndroid API is unavailable.',
      };
    }

    const GRANTED = PermissionsAndroid.RESULTS?.GRANTED ?? 'granted';
    if (apiLevel >= 31) {
      const scanPerm =
        PermissionsAndroid.PERMISSIONS?.BLUETOOTH_SCAN ?? 'android.permission.BLUETOOTH_SCAN';
      const connectPerm =
        PermissionsAndroid.PERMISSIONS?.BLUETOOTH_CONNECT ??
        'android.permission.BLUETOOTH_CONNECT';
      const statuses = await PermissionsAndroid.requestMultiple([scanPerm, connectPerm]);
      const scanGranted = statuses?.[scanPerm] === GRANTED;
      const connectGranted = statuses?.[connectPerm] === GRANTED;
      const granted = scanGranted && connectGranted;
      return {
        granted,
        scanGranted,
        connectGranted,
        error: granted
          ? undefined
          : 'PERMISSION_DENIED: Android 12+ Nearby Devices (BLUETOOTH_SCAN & BLUETOOTH_CONNECT) permissions are required.',
      };
    }

    const fineLocPerm =
      PermissionsAndroid.PERMISSIONS?.ACCESS_FINE_LOCATION ??
      'android.permission.ACCESS_FINE_LOCATION';
    const statuses = await PermissionsAndroid.requestMultiple([fineLocPerm]);
    const locationGranted = statuses?.[fineLocPerm] === GRANTED;
    return {
      granted: locationGranted,
      scanGranted: locationGranted,
      connectGranted: true,
      locationGranted,
      error: locationGranted
        ? undefined
        : 'PERMISSION_DENIED: Location permission (ACCESS_FINE_LOCATION) is required for BLE scanning on Android 11 and below.',
    };
  }

  public async connectBleGattDevice(
    address: string,
    serviceUuid: string,
    txCharUuid: string,
    rxCharUuid?: string
  ): Promise<{
    connected: boolean;
    address: string;
    notificationsSubscribed?: boolean;
    rxCharacteristicAvailable?: boolean;
  }> {
    const mod = this.getModule();
    if (!mod) {
      throw new Error('NATIVE_TRANSPORT_UNAVAILABLE: DfarmHardwareTransport native module is not linked.');
    }
    if (rxCharUuid && typeof mod.connectBleGattDeviceWithRx === 'function') {
      return mod.connectBleGattDeviceWithRx(address, serviceUuid, txCharUuid, rxCharUuid);
    }
    return mod.connectBleGattDevice(address, serviceUuid, txCharUuid);
  }

  public async writeBleGattRx(
    base64Payload: string
  ): Promise<{ written: boolean; status?: number; bytesWritten?: number }> {
    const mod = this.getModule();
    if (!mod || typeof mod.writeBleGattRx !== 'function') {
      throw new Error('NATIVE_BLE_WRITE_UNAVAILABLE: DfarmHardwareTransport.writeBleGattRx is not linked.');
    }
    return mod.writeBleGattRx(base64Payload);
  }

  public async disconnectBleDevice(): Promise<boolean> {
    if (this.activeEmitterCleanup) {
      this.activeEmitterCleanup();
      this.activeEmitterCleanup = null;
    }
    const mod = this.getModule();
    if (!mod) return true;
    return mod.disconnectBleDevice();
  }

  public subscribeBleEvents(handlers: {
    onDataFrame: (evt: BleDataFrameEvent) => void;
    onStateChange?: (evt: BleHardwareStateEvent) => void;
  }): () => void {
    const emitter = this.getEventEmitter();
    if (!emitter) {
      throw new Error(
        'NATIVE_EVENT_EMITTER_UNAVAILABLE: Cannot subscribe to BLE notifications because NativeEventEmitter is unavailable.'
      );
    }

    // Prevent duplicate subscriptions if caller reconnects without unsubscribing first.
    if (this.activeEmitterCleanup) {
      this.activeEmitterCleanup();
      this.activeEmitterCleanup = null;
    }

    const dataSub = emitter.addListener('dfarmBleDataFrame', (rawEvt: any) => {
      const address = typeof rawEvt?.address === 'string' ? rawEvt.address.trim() : '';
      const rawBase64 =
        typeof rawEvt?.base64Payload === 'string' ? rawEvt.base64Payload : '';
      if (!rawBase64) return;
      try {
        const bytes = decodeBase64ToBytes(rawBase64);
        handlers.onDataFrame({ address, bytes, rawBase64 });
      } catch {
        handlers.onStateChange?.({
          state: 'ERROR',
          address,
        });
      }
    });

    const stateSub = emitter.addListener('dfarmHardwareState', (rawEvt: any) => {
      const state = typeof rawEvt?.state === 'string' ? rawEvt.state : 'UNKNOWN';
      const address = typeof rawEvt?.address === 'string' ? rawEvt.address.trim() : '';
      handlers.onStateChange?.({
        state,
        address,
        status: typeof rawEvt?.status === 'number' ? rawEvt.status : undefined,
        mtu: typeof rawEvt?.mtu === 'number' ? rawEvt.mtu : undefined,
        notificationsSubscribed:
          typeof rawEvt?.notificationsSubscribed === 'boolean'
            ? rawEvt.notificationsSubscribed
            : undefined,
        rxCharacteristicAvailable:
          typeof rawEvt?.rxCharacteristicAvailable === 'boolean'
            ? rawEvt.rxCharacteristicAvailable
            : undefined,
      });
    });

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      try {
        dataSub?.remove?.();
      } catch {
        // ignore listener cleanup error
      }
      try {
        stateSub?.remove?.();
      } catch {
        // ignore listener cleanup error
      }
      if (this.activeEmitterCleanup === cleanup) {
        this.activeEmitterCleanup = null;
      }
    };

    this.activeEmitterCleanup = cleanup;
    return cleanup;
  }

  public async printEscPosBluetooth(
    address: string,
    base64EscPosPayload: string
  ): Promise<{ printed: boolean; bytesWritten: number; verifiedOnPhysicalHardware: boolean }> {
    const mod = this.getModule();
    if (!mod) {
      throw new Error('NATIVE_TRANSPORT_UNAVAILABLE: Bluetooth thermal printer transport is not linked.');
    }
    return mod.printEscPosBluetooth(address, base64EscPosPayload);
  }
}

/**
 * Adapts `NativeHardwareTransportDriver` to the canonical shared `Esp32BleTransport` contract
 * using the Nordic UART Service (NUS) UUIDs. Never uses Classic SPP sockets for analyzer data.
 */
export function createAndroidEsp32BleTransport(
  driver: NativeHardwareTransportDriver
): Esp32BleTransport {
  const nusServiceLower = ESP32_NORDIC_UART_PROFILE.serviceUuid.toLowerCase();
  let activeUnsubscribe: (() => void) | null = null;

  return {
    async scanForBridges(timeoutMs = 6000): Promise<Esp32BleDiscoveredDevice[]> {
      const raw = await driver.scanBleGattDevices(timeoutMs);
      const mapped = raw.map((dev) => ({
        deviceId: dev.address,
        name: dev.name || null,
        rssiDbm: typeof dev.rssi === 'number' ? dev.rssi : null,
        serviceUuids: Array.isArray(dev.serviceUuids)
          ? dev.serviceUuids.map((u) => String(u).toLowerCase())
          : [],
      }));
      // Sort Nordic UART advertisers and DDFarm-EKOMILK devices first.
      return mapped.sort((a, b) => {
        const aNus = a.serviceUuids.includes(nusServiceLower) ? 1 : 0;
        const bNus = b.serviceUuids.includes(nusServiceLower) ? 1 : 0;
        if (aNus !== bNus) return bNus - aNus;
        const aName = (a.name ?? '').toUpperCase().includes('EKOMILK') ? 1 : 0;
        const bName = (b.name ?? '').toUpperCase().includes('EKOMILK') ? 1 : 0;
        if (aName !== bName) return bName - aName;
        return (b.rssiDbm ?? -999) - (a.rssiDbm ?? -999);
      });
    },

    async connect(deviceId: string): Promise<void> {
      const res = await driver.connectBleGattDevice(
        deviceId,
        ESP32_NORDIC_UART_PROFILE.serviceUuid,
        ESP32_NORDIC_UART_PROFILE.txCharacteristicUuid,
        ESP32_NORDIC_UART_PROFILE.rxCharacteristicUuid
      );
      if (!res?.connected) {
        throw new Error(`BLE_CONNECT_FAILED: Failed connecting to BLE device ${deviceId}.`);
      }
      if (res.notificationsSubscribed === false) {
        await driver.disconnectBleDevice().catch(() => {});
        throw new Error(
          `GATT_CCCD_WRITE_FAILED: BLE connected to ${deviceId}, but TX notification subscription was not confirmed.`
        );
      }
    },

    async disconnect(_deviceId: string): Promise<void> {
      if (activeUnsubscribe) {
        activeUnsubscribe();
        activeUnsubscribe = null;
      }
      await driver.disconnectBleDevice();
    },

    async sendCommand(_deviceId: string, commandText: string): Promise<void> {
      if (!isValidKeypadBleCommand(commandText)) {
        throw new Error(
          'BLE_READ_ONLY_ANALYZER_UART: Only documented KEY|<commandId>|<MODE|UP|DOWN|OK> GPIO keypad commands may be sent over BLE RX.'
        );
      }
      if (typeof driver.writeBleGattRx !== 'function') {
        throw new Error(
          'NATIVE_BLE_WRITE_UNAVAILABLE: Native Android BLE RX write method is unavailable.'
        );
      }
      const bytes = encodeUtf8Bytes(commandText);
      const base64Payload = encodeBytesToBase64(bytes);
      const res = await driver.writeBleGattRx(base64Payload);
      if (!res?.written) {
        throw new Error('GATT_WRITE_FAILED: Native Android BLE RX write was not confirmed.');
      }
    },

    subscribeNotifications(
      deviceId: string,
      onChunk: (chunk: Uint8Array | string) => void,
      onDisconnect?: (reason?: string) => void
    ): () => void {
      if (activeUnsubscribe) {
        activeUnsubscribe();
        activeUnsubscribe = null;
      }
      const targetAddrLower = deviceId.trim().toLowerCase();

      let released = false;
      const unsub = driver.subscribeBleEvents({
        onDataFrame: (evt) => {
          if (released) return;
          if (evt.address && evt.address.toLowerCase() !== targetAddrLower) {
            return;
          }
          onChunk(evt.bytes);
        },
        onStateChange: (evt) => {
          if (released) return;
          if (evt.address && evt.address.toLowerCase() !== targetAddrLower) {
            return;
          }
          if (evt.state === 'DISCONNECTED') {
            released = true;
            unsub();
            onDisconnect?.('BLE GATT disconnected');
          } else if (evt.state === 'ERROR') {
            released = true;
            unsub();
            onDisconnect?.(
              evt.status !== undefined
                ? `BLE GATT error (status=${evt.status})`
                : 'BLE GATT error'
            );
          }
        },
      });

      const wrapped = () => {
        if (released) return;
        released = true;
        unsub();
        if (activeUnsubscribe === wrapped) {
          activeUnsubscribe = null;
        }
      };
      activeUnsubscribe = wrapped;
      return wrapped;
    },
  };
}

export const defaultNativeHardwareTransport = new AndroidNativeHardwareTransport();
