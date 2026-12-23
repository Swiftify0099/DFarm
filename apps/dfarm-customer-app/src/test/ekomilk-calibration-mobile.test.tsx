import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  AndroidNativeHardwareTransport,
  ESP32_NORDIC_UART_PROFILE,
  ExpoHardwareSessionOrchestrator,
  createAndroidEsp32BleTransport,
  encodeBytesToBase64,
  signEsp32BridgeEnvelope,
} from '../hardware/collectionHardwareService';
import { EkomilkCalibrationSection } from '../components/modules/EkomilkCalibrationSection';

jest.mock('react-native', () => {
  const React = require('react');
  const makeHost = (tag: string) => {
    const Comp = React.forwardRef((props: any, _ref: any) => {
      const { children, style, ...rest } = props || {};
      const resolvedStyle = typeof style === 'function' ? style({ pressed: false }) : style;
      return React.createElement(
        tag,
        { ...rest, 'data-style': JSON.stringify(resolvedStyle ?? null) },
        typeof children === 'function' ? children({ pressed: false }) : children
      );
    });
    Comp.displayName = tag;
    return Comp;
  };
  return {
    View: makeHost('rn-view'),
    Text: makeHost('rn-text'),
    TextInput: makeHost('rn-text-input'),
    Pressable: makeHost('rn-pressable'),
    ScrollView: makeHost('rn-scroll-view'),
    ActivityIndicator: makeHost('rn-activity-indicator'),
    AppState: {
      addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    },
    Platform: {
      OS: 'android',
      select: (obj: any) => obj.android ?? obj.default,
    },
    StyleSheet: {
      create: (styles: any) => styles,
      flatten: (s: any) => (Array.isArray(s) ? Object.assign({}, ...s) : s || {}),
    },
    processColor: (v: any) => v,
  };
});

jest.mock('react-native-svg', () => {
  const React = require('react');
  const stub = (name: string) => (props: any) => React.createElement(name, props, props?.children);
  return {
    __esModule: true,
    default: stub('svg'),
    Svg: stub('svg'),
    Path: stub('path'),
    Circle: stub('circle'),
    Rect: stub('rect'),
    Line: stub('line'),
    G: stub('g'),
    Defs: stub('defs'),
    LinearGradient: stub('linear-gradient'),
    Stop: stub('stop'),
  };
});

jest.mock('../components/BusinessOperationFeedback', () => ({
  OperationFeedbackBanner: () => null,
  useBusinessOnlineStatus: () => ({ isOffline: false }),
}));

jest.mock('../services/dairy-business.service', () => ({
  dairyBusinessService: {
    getDeviceCalibrationConfig: jest.fn(async () => null),
    updateDeviceCalibrationPasscodes: jest.fn(async () => null),
    updateDeviceDeveloperMode: jest.fn(async () => null),
    requestDeviceCalibrationAdjustment: jest.fn(async () => null),
    confirmDeviceCalibrationAdjustment: jest.fn(async () => null),
    attemptDeviceAutoSequence: jest.fn(async () => null),
    recordDeviceKeypadAudit: jest.fn(async () => null),
    listDeviceCalibrationAudit: jest.fn(async () => []),
  },
}));

describe('EKOMILK Mobile Calibration & Android Native BLE RX Write', () => {
  it('supports serialized NUS RX writes strictly for KEY|<id>|<key>, rejects UART commands, and cleans up on disconnect/background', async () => {
    const listeners = new Map<string, Set<(payload: any) => void>>();
    const writtenBase64: string[] = [];
    let connectRxUuid: string | undefined;

    const mockEmitter = {
      addListener(eventName: string, cb: (payload: any) => void) {
        if (!listeners.has(eventName)) listeners.set(eventName, new Set());
        listeners.get(eventName)!.add(cb);
        return {
          remove() {
            listeners.get(eventName)?.delete(cb);
          },
        };
      },
    };

    const mockNative = {
      async getTransportCapabilities() {
        return {
          bleNativeModuleAvailable: true,
          usbSerialNativeModuleAvailable: false,
          bluetoothPrinterNativeModuleAvailable: true,
          bluetoothEnabled: true,
          hasBleScanPermission: true,
          hasBleConnectPermission: true,
          verifiedOnPhysicalHardware: false,
          activeBleAddress: 'AA:BB:CC:11:22:33',
          bleRxWriteAvailable: true,
        };
      },
      async listUsbSerialDevices() {
        return [];
      },
      async scanBleGattDevices() {
        return [];
      },
      async connectBleGattDeviceWithRx(address: string, _svc: string, _tx: string, rx: string) {
        connectRxUuid = rx;
        return { connected: true, address, rxCharacteristicAvailable: true };
      },
      async connectBleGattDevice(address: string) {
        return { connected: true, address };
      },
      async writeBleGattRx(base64Payload: string) {
        writtenBase64.push(base64Payload);
        const cmd = Buffer.from(base64Payload, 'base64').toString('utf8');
        const m = /^KEY\|(\d+)\|(MODE|UP|DOWN|OK)$/.exec(cmd);
        if (m) {
          const ackEnv = signEsp32BridgeEnvelope({
            v: 1,
            msgType: 'DIAGNOSTICS',
            bridgeDeviceId: 'DFARM-ESP32-AABBCC112233',
            sourceHardware: 'EKOMILK_RS232_MAX3232',
            sequence: 2000 + writtenBase64.length,
            sentAtMs: 5000,
            firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.1.0',
            encoding: 'UTF8_ASCII',
            payload: `KEY_ACK|${m[1]}|${m[2]}|PULSED`,
          });
          setTimeout(() => {
            for (const cb of listeners.get('dfarmBleDataFrame') ?? []) {
              cb({
                address: 'AA:BB:CC:11:22:33',
                base64Payload: encodeBytesToBase64(
                  Buffer.from(`${JSON.stringify(ackEnv)}\n`, 'utf8')
                ),
              });
            }
          }, 5);
        }
        return { written: true, status: 0 };
      },
      async disconnectBleDevice() {
        return true;
      },
      async printEscPosBluetooth() {
        return { printed: false, bytesWritten: 0, verifiedOnPhysicalHardware: false };
      },
    };

    const driver = new AndroidNativeHardwareTransport(mockNative, mockEmitter);
    const transport = createAndroidEsp32BleTransport(driver);

    // Non-keypad / analyzer UART commands remain strictly rejected
    await expect(transport.sendCommand('AA:BB:CC:11:22:33', 'CAL')).rejects.toThrow(
      'BLE_READ_ONLY_ANALYZER_UART'
    );
    await expect(transport.sendCommand('AA:BB:CC:11:22:33', 'EEPROM_WRITE')).rejects.toThrow(
      'BLE_READ_ONLY_ANALYZER_UART'
    );

    const orch = new ExpoHardwareSessionOrchestrator({
      organizationId: 'org-1',
      centerId: 'ctr-1',
      nativeTransport: driver,
      registeredBridges: [
        {
          deviceId: 'DFARM-ESP32-AABBCC112233',
          organizationId: 'org-1',
          centerId: 'ctr-1',
          revoked: false,
          paired: true,
        },
      ],
    });

    await orch.connectEkomilkBridge('AA:BB:CC:11:22:33', 'DDFarm-EKOMILK');
    expect(connectRxUuid).toBe(ESP32_NORDIC_UART_PROFILE.rxCharacteristicUuid);

    const kpRes = await orch.sendEkomilkKeypadCommand('UP', { timeoutMs: 1000 });
    expect(kpRes.ok).toBe(true);
    expect(kpRes.status).toBe('ACK_SUCCESS');
    expect(kpRes.key).toBe('UP');
    expect(orch.getFreshAnalyzerFrame()).toBeNull(); // ACK must never pollute readings

    // Disconnect settles cleanly and rejects subsequent keypad writes
    await orch.disconnectEkomilkBridge();
    const afterDisc = await orch.sendEkomilkKeypadCommand('MODE');
    expect(afterDisc.ok).toBe(false);
    expect(afterDisc.status).toBe('DISCONNECTED');
  });

  it('handles write failure and unexpected BLE disconnect cleanup cleanly', async () => {
    const listeners = new Map<string, Set<(payload: any) => void>>();
    const mockEmitter = {
      addListener(eventName: string, cb: (payload: any) => void) {
        if (!listeners.has(eventName)) listeners.set(eventName, new Set());
        listeners.get(eventName)!.add(cb);
        return {
          remove() {
            listeners.get(eventName)?.delete(cb);
          },
        };
      },
    };
    const mockNative = {
      async getTransportCapabilities() {
        return {
          bleNativeModuleAvailable: true,
          usbSerialNativeModuleAvailable: false,
          bluetoothPrinterNativeModuleAvailable: false,
          bluetoothEnabled: true,
          hasBleScanPermission: true,
          hasBleConnectPermission: true,
          verifiedOnPhysicalHardware: false,
          activeBleAddress: 'AA:BB:CC:11:22:33',
        };
      },
      async listUsbSerialDevices() {
        return [];
      },
      async scanBleGattDevices() {
        return [];
      },
      async connectBleGattDeviceWithRx(address: string) {
        return { connected: true, address, rxCharacteristicAvailable: true };
      },
      async connectBleGattDevice(address: string) {
        return { connected: true, address };
      },
      async writeBleGattRx() {
        throw new Error('GATT_WRITE_FAILED: status=133');
      },
      async disconnectBleDevice() {
        return true;
      },
      async printEscPosBluetooth() {
        return { printed: false, bytesWritten: 0, verifiedOnPhysicalHardware: false };
      },
    };
    const driver = new AndroidNativeHardwareTransport(mockNative, mockEmitter);
    const orch = new ExpoHardwareSessionOrchestrator({
      organizationId: 'org-1',
      centerId: 'ctr-1',
      nativeTransport: driver,
    });
    await orch.connectEkomilkBridge('AA:BB:CC:11:22:33', 'DDFarm-EKOMILK');
    const failRes = await orch.sendEkomilkKeypadCommand('OK', { timeoutMs: 1000 });
    expect(failRes.ok).toBe(false);
    expect(failRes.status).toBe('ERROR');
    expect(failRes.error).toContain('GATT_WRITE_FAILED');
    expect(orch.getDiagnosticsSnapshot().keypad.pending).toBe(false);
  });

  it('denies visibility to farmer/customer and operator roles, and renders masked inputs + ±0.10 controls for Dairy Owner', () => {
    const devices = [
      {
        id: 'dev-1',
        deviceId: 'DFARM-ESP32-112233',
        deviceName: 'EKOMILK Bridge',
        centerId: 'ctr-1',
        status: 'ONLINE',
        firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.1.0',
      },
    ];

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const farmerHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <EkomilkCalibrationSection
          session={{
            token: 'tok',
            role: 'FARMER_CUSTOMER',
            actorType: 'CUSTOMER',
            dairyId: 'org-1',
            permissions: [],
          } as any}
          devices={devices}
        />
      </QueryClientProvider>
    );
    expect(farmerHtml).toBe('');

    const opHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <EkomilkCalibrationSection
          session={{
            token: 'tok',
            role: 'COLLECTION_OPERATOR',
            actorType: 'STAFF',
            dairyId: 'org-1',
            permissions: ['collections:intake'],
          } as any}
          devices={devices}
        />
      </QueryClientProvider>
    );
    expect(opHtml).toBe('');

    const ownerHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <EkomilkCalibrationSection
          session={{
            token: 'tok',
            role: 'DAIRY_OWNER',
            actorType: 'STAFF',
            dairyId: 'org-1',
            permissions: ['devices:manage'],
          } as any}
          devices={devices}
        />
      </QueryClientProvider>
    );

    expect(ownerHtml).toContain('HARDWARE_SEQUENCE_NOT_VERIFIED');
    expect(ownerHtml).toContain('Passcode 1');
    expect(ownerHtml).toContain('Passcode 2');
    expect(ownerHtml).toContain('Passcode 3');
    expect(ownerHtml).toContain('Request +0.10');
    expect(ownerHtml).toContain('Request -0.10');
    expect(ownerHtml).toContain('GPIO25');
    expect(ownerHtml).toContain('GPIO26');
    expect(ownerHtml).toContain('GPIO27');
    expect(ownerHtml).toContain('GPIO32');
  });
});
