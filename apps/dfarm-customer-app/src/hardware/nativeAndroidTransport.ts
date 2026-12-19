/**
 * D6.1 — Native Android Hardware Transport Bridge (TypeScript Client Contract)
 *
 * Connects React Native JS orchestrators to `DfarmHardwareTransportModule` (Kotlin)
 * when running on Android, or fails closed cleanly with structured error codes
 * when running on Web/Node/unlinked runtimes without fabricating availability.
 */

export interface NativeTransportCapabilityReport {
  bleNativeModuleAvailable: boolean;
  usbSerialNativeModuleAvailable: boolean;
  bluetoothPrinterNativeModuleAvailable: boolean;
  bluetoothEnabled: boolean;
  hasBleScanPermission: boolean;
  hasBleConnectPermission: boolean;
  verifiedOnPhysicalHardware: boolean;
  activeBleAddress: string | null;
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
}

export interface NativeHardwareTransportDriver {
  isLinked(): boolean;
  getCapabilities(): Promise<NativeTransportCapabilityReport>;
  listUsbSerialDevices(requestPermissionForDeviceId?: number): Promise<UsbSerialDeviceDescriptor[]>;
  scanBleGattDevices(timeoutMs?: number): Promise<BleScanDeviceDescriptor[]>;
  connectBleGattDevice(
    address: string,
    serviceUuid: string,
    txCharUuid: string
  ): Promise<{ connected: boolean; address: string }>;
  disconnectBleDevice(): Promise<boolean>;
  printEscPosBluetooth(
    address: string,
    base64EscPosPayload: string
  ): Promise<{ printed: boolean; bytesWritten: number; verifiedOnPhysicalHardware: boolean }>;
}

function resolveReactNativeDfarmModule(): any | null {
  try {
    // Only resolve in React Native runtime when NativeModules exists; never fail in Node/Web Jest.
    if (typeof navigator !== 'undefined' && navigator.product === 'ReactNative') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const rn = require('react-native');
      return rn?.NativeModules?.DfarmHardwareTransport ?? null;
    }
  } catch {
    // Fall through cleanly when react-native is not loaded (Web/Jest)
  }
  return null;
}

export class AndroidNativeHardwareTransport implements NativeHardwareTransportDriver {
  constructor(private readonly nativeModuleOverride?: any) {}

  private getModule(): any | null {
    return this.nativeModuleOverride !== undefined
      ? this.nativeModuleOverride
      : resolveReactNativeDfarmModule();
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

  public async connectBleGattDevice(
    address: string,
    serviceUuid: string,
    txCharUuid: string
  ): Promise<{ connected: boolean; address: string }> {
    const mod = this.getModule();
    if (!mod) {
      throw new Error('NATIVE_TRANSPORT_UNAVAILABLE: DfarmHardwareTransport native module is not linked.');
    }
    return mod.connectBleGattDevice(address, serviceUuid, txCharUuid);
  }

  public async disconnectBleDevice(): Promise<boolean> {
    const mod = this.getModule();
    if (!mod) return true;
    return mod.disconnectBleDevice();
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

export const defaultNativeHardwareTransport = new AndroidNativeHardwareTransport();
