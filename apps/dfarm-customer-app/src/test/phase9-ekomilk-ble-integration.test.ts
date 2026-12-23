import {
  AndroidNativeHardwareTransport,
  ESP32_NORDIC_UART_PROFILE,
  ExpoHardwareSessionOrchestrator,
  KAM98_2A_CAPTURED_FIXTURE_29_DIGIT,
  createAndroidEsp32BleTransport,
  decodeBase64ToBytes,
  evaluateEkomilkMilkCollectionSuitability,
  signEsp32BridgeEnvelope,
} from '../hardware/collectionHardwareService';

function encodeAsciiToBase64(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64');
}

describe('Phase 9 — Android Native BLE NUS Transport & KAM98-2A Orchestrator Integration', () => {
  it('decodes base64 BLE notification chunks accurately and supports split JSON reassembly', () => {
    const sample = '04500960331800000000000004728';
    const b64 = encodeAsciiToBase64(sample);
    const bytes = decodeBase64ToBytes(b64);
    expect(new TextDecoder().decode(bytes)).toBe(sample);
    expect(decodeBase64ToBytes('').length).toBe(0);
  });

  it('manages NativeEventEmitter subscriptions cleanly with no duplicates, filters by device address, and cleans up on disconnect', async () => {
    const listeners = new Map<string, Set<(payload: any) => void>>();
    const addListenerCalls: string[] = [];
    const removeCalls: string[] = [];

    const mockEmitter = {
      addListener(eventName: string, cb: (payload: any) => void) {
        addListenerCalls.push(eventName);
        if (!listeners.has(eventName)) listeners.set(eventName, new Set());
        listeners.get(eventName)!.add(cb);
        return {
          remove() {
            removeCalls.push(eventName);
            listeners.get(eventName)?.delete(cb);
          },
        };
      },
    };

    const emit = (eventName: string, payload: any) => {
      for (const cb of listeners.get(eventName) ?? []) cb(payload);
    };

    let connectArgs: any[] = [];
    let disconnectCount = 0;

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
        };
      },
      async listUsbSerialDevices() {
        return [];
      },
      async scanBleGattDevices() {
        return [
          {
            address: '11:22:33:44:55:66',
            name: 'Random Sensor',
            rssi: -45,
            serviceUuids: ['0000180f-0000-1000-8000-00805f9b34fb'],
          },
          {
            address: 'AA:BB:CC:11:22:33',
            name: 'DDFarm-EKOMILK',
            rssi: -62,
            serviceUuids: [ESP32_NORDIC_UART_PROFILE.serviceUuid],
          },
        ];
      },
      async connectBleGattDevice(address: string, serviceUuid: string, txCharUuid: string) {
        connectArgs = [address, serviceUuid, txCharUuid];
        return { connected: true, address };
      },
      async disconnectBleDevice() {
        disconnectCount += 1;
        return true;
      },
      async printEscPosBluetooth() {
        return { printed: false, bytesWritten: 0, verifiedOnPhysicalHardware: false };
      },
    };

    const driver = new AndroidNativeHardwareTransport(mockNative, mockEmitter);
    const bleTransport = createAndroidEsp32BleTransport(driver);

    const orchestrator = new ExpoHardwareSessionOrchestrator({
      organizationId: 'org-dairy-1',
      centerId: 'center-a',
      nativeTransport: driver,
      registeredBridges: [
        {
          deviceId: 'DFARM-ESP32-AABBCC112233',
          organizationId: 'org-dairy-1',
          centerId: 'center-a',
          revoked: false,
          paired: true,
          firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.0.0',
        },
      ],
    });

    // Scan sorts Nordic UART advertisers first
    const found = await orchestrator.scanForEkomilkBridges(5000);
    expect(found[0]?.deviceId).toBe('AA:BB:CC:11:22:33');
    expect(found[0]?.serviceUuids).toContain(ESP32_NORDIC_UART_PROFILE.serviceUuid);

    // Connect passes canonical Nordic UART service + TX characteristic UUIDs
    await orchestrator.connectEkomilkBridge('AA:BB:CC:11:22:33', 'DDFarm-EKOMILK');
    expect(connectArgs).toEqual([
      'AA:BB:CC:11:22:33',
      ESP32_NORDIC_UART_PROFILE.serviceUuid,
      ESP32_NORDIC_UART_PROFILE.txCharacteristicUuid,
    ]);
    expect(addListenerCalls).toEqual(['dfarmBleDataFrame', 'dfarmHardwareState']);

    // Read-only safeguard: non-keypad / analyzer UART commands remain strictly rejected
    await expect(bleTransport.sendCommand('AA:BB:CC:11:22:33', 'CAL')).rejects.toThrow(
      'BLE_READ_ONLY_ANALYZER_UART'
    );

    // Frame from another BLE address must be ignored
    const otherEnvelope = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'RAW_SERIAL_FRAME',
      bridgeDeviceId: 'DFARM-ESP32-AABBCC112233',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 1,
      sentAtMs: 1000,
      encoding: 'UTF8_ASCII',
      payload: '09900990331800000000000004728',
    });
    emit('dfarmBleDataFrame', {
      address: 'FF:FF:FF:FF:FF:FF',
      base64Payload: encodeAsciiToBase64(`${JSON.stringify(otherEnvelope)}\n`),
    });
    expect(orchestrator.getFreshAnalyzerFrame()).toBeNull();

    // Valid registered envelope fragmented across 20-byte base64 notifications
    const env1 = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'RAW_SERIAL_FRAME',
      bridgeDeviceId: 'DFARM-ESP32-AABBCC112233',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 1001,
      sentAtMs: 2000,
      firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.0.0',
      baudRate: 2400,
      encoding: 'UTF8_ASCII',
      payload: KAM98_2A_CAPTURED_FIXTURE_29_DIGIT,
    });
    const wire1 = `${JSON.stringify(env1)}\n`;
    for (let i = 0; i < wire1.length; i += 20) {
      emit('dfarmBleDataFrame', {
        address: 'aa:bb:cc:11:22:33',
        base64Payload: encodeAsciiToBase64(wire1.slice(i, i + 20)),
      });
    }

    const fresh1 = orchestrator.getFreshAnalyzerFrame();
    expect(fresh1).not.toBeNull();
    expect(fresh1?.channels.fat.value).toBe(4.5);
    expect(fresh1?.channels.snf.value).toBe(9.6);
    expect(fresh1?.channels.clr.value).toBe(33.18);
    expect(fresh1?.channels.addedWater.value).toBe(0);
    expect(fresh1?.channels.protein.value).toBe(0);
    expect(fresh1?.unknownFields).toEqual({ unknownA: '000000', unknownB: '04728' });
    expect(fresh1?.isStable).toBe(false);

    // Second matching frame reaches stability
    const env2 = signEsp32BridgeEnvelope({
      ...env1,
      sequence: 1002,
      sentAtMs: 3500,
    });
    emit('dfarmBleDataFrame', {
      address: 'AA:BB:CC:11:22:33',
      base64Payload: encodeAsciiToBase64(`${JSON.stringify(env2)}\n`),
    });
    const fresh2 = orchestrator.getFreshAnalyzerFrame();
    expect(fresh2?.isStable).toBe(true);
    expect(fresh2?.stabilityReason).toBe('CONSECUTIVE_MATCH');

    // Clearing attempt on farmer switch drops stale reading while keeping BLE connected
    orchestrator.clearAttemptReadings();
    expect(orchestrator.getFreshAnalyzerFrame()).toBeNull();
    expect(orchestrator.getDiagnosticsSnapshot().esp32.connectionState).toBe('CONNECTED');

    // Disconnect cleans up subscriptions strictly without duplicates
    await orchestrator.disconnectEkomilkBridge();
    expect(disconnectCount).toBe(1);
    expect(removeCalls).toContain('dfarmBleDataFrame');
    expect(removeCalls).toContain('dfarmHardwareState');
    expect(listeners.get('dfarmBleDataFrame')?.size ?? 0).toBe(0);
    expect(listeners.get('dfarmHardwareState')?.size ?? 0).toBe(0);
  });

  it('keeps UNREGISTERED_DEVICE readings in read-only diagnostic preview and blocks trusted application', async () => {
    const orchestrator = new ExpoHardwareSessionOrchestrator({
      organizationId: 'org-dairy-1',
      centerId: 'center-a',
      registeredBridges: [],
    });

    const unregEnv = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'RAW_SERIAL_FRAME',
      bridgeDeviceId: 'DFARM-ESP32-UNREGISTERED',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 5,
      sentAtMs: 5000,
      firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.0.0',
      encoding: 'UTF8_ASCII',
      payload: KAM98_2A_CAPTURED_FIXTURE_29_DIGIT,
    });

    orchestrator.esp32Bridge.pushBleChunk(`${JSON.stringify(unregEnv)}\n`);
    // Wait: invoke via direct private flow? Better: verify pushBleChunk reports UNREGISTERED_DEVICE
    const results = orchestrator.esp32Bridge.pushBleChunk(`${JSON.stringify(unregEnv)}\n`);
    expect(results[0]?.trusted).toBe(false);
    expect(results[0]?.trustStatus).toBe('UNREGISTERED_DEVICE');
    expect(orchestrator.getFreshAnalyzerFrame()).toBeNull();
  });

  it('flags water diagnostic zero frames as measured zeros yet unsuitable for normal milk collection', () => {
    const orchestrator = new ExpoHardwareSessionOrchestrator({
      organizationId: 'org-dairy-1',
      centerId: 'center-a',
    });

    const waterEnv = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'RAW_SERIAL_FRAME',
      bridgeDeviceId: 'DFARM-ESP32-WATER',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 1,
      sentAtMs: 6000,
      encoding: 'UTF8_ASCII',
      payload: '00000000000000000000000000000',
    });
    const decoded = orchestrator.ingestVerifiedBridgeEnvelope(waterEnv);
    expect(decoded.frames).toHaveLength(1);
    const f = decoded.frames[0]!;
    expect(f.channels.snf.status).toBe('MEASURED');
    expect(f.channels.snf.value).toBe(0);
    const suitability = evaluateEkomilkMilkCollectionSuitability(f);
    expect(suitability.suitableForCollection).toBe(false);
    expect(suitability.isWaterDiagnosticCandidate).toBe(true);
  });

  it('propagates BLE permission errors cleanly during scan', async () => {
    const mockNative = {
      async getTransportCapabilities() {
        return {
          bleNativeModuleAvailable: true,
          usbSerialNativeModuleAvailable: false,
          bluetoothPrinterNativeModuleAvailable: false,
          bluetoothEnabled: true,
          hasBleScanPermission: false,
          hasBleConnectPermission: false,
          verifiedOnPhysicalHardware: false,
          activeBleAddress: null,
        };
      },
      async listUsbSerialDevices() {
        return [];
      },
      async scanBleGattDevices() {
        throw new Error('PERMISSION_DENIED: BLUETOOTH_SCAN not granted');
      },
      async connectBleGattDevice() {
        return { connected: false, address: '' };
      },
      async disconnectBleDevice() {
        return true;
      },
      async printEscPosBluetooth() {
        return { printed: false, bytesWritten: 0, verifiedOnPhysicalHardware: false };
      },
    };
    const driver = new AndroidNativeHardwareTransport(mockNative, null);
    const orchestrator = new ExpoHardwareSessionOrchestrator({ nativeTransport: driver });
    await expect(orchestrator.scanForEkomilkBridges()).rejects.toThrow('PERMISSION_DENIED');
    expect(orchestrator.getDiagnosticsSnapshot().bleError).toContain('PERMISSION_DENIED');
  });
});
