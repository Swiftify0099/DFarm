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

  it('tracks firmware bridgeDeviceId separately from BLE MAC, matches legacy lowercase ESP32 registrations, and transitions trust on syncTenantContext', async () => {
    const listeners = new Map<string, Set<(payload: any) => void>>();
    const mockEmitter = {
      addListener(eventName: string, cb: (payload: any) => void) {
        if (!listeners.has(eventName)) listeners.set(eventName, new Set());
        listeners.get(eventName)!.add(cb);
        return { remove: () => listeners.get(eventName)?.delete(cb) };
      },
    };
    const emit = (eventName: string, payload: any) => {
      for (const cb of listeners.get(eventName) ?? []) cb(payload);
    };
    let disconnectedAddr: string | null = null;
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
          activeBleAddress: null,
        };
      },
      async listUsbSerialDevices() {
        return [];
      },
      async scanBleGattDevices() {
        return [];
      },
      async connectBleGattDevice(address: string) {
        return { connected: true, address };
      },
      async disconnectBleDevice() {
        disconnectedAddr = 'AA:BB:CC:11:22:33';
        return true;
      },
      async printEscPosBluetooth() {
        return { printed: false, bytesWritten: 0, verifiedOnPhysicalHardware: false };
      },
    };
    const driver = new AndroidNativeHardwareTransport(mockNative, mockEmitter);
    const orchestrator = new ExpoHardwareSessionOrchestrator({
      organizationId: 'org-dairy-1',
      centerId: 'center-a',
      nativeTransport: driver,
      registeredBridges: [],
    });

    await orchestrator.connectEkomilkBridge('AA:BB:CC:11:22:33', 'DDFarm-EKOMILK');
    const unregEnv = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'RAW_SERIAL_FRAME',
      bridgeDeviceId: 'DFARM-ESP32-AABBCC112233',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 10,
      sentAtMs: 1000,
      firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.2.0',
      encoding: 'UTF8_ASCII',
      payload: KAM98_2A_CAPTURED_FIXTURE_29_DIGIT,
    });
    emit('dfarmBleDataFrame', {
      address: 'AA:BB:CC:11:22:33',
      base64Payload: encodeAsciiToBase64(`${JSON.stringify(unregEnv)}\n`),
    });

    const diagBefore = orchestrator.getDiagnosticsSnapshot();
    expect(diagBefore.esp32.bridgeDeviceId).toBe('DFARM-ESP32-AABBCC112233');
    expect(diagBefore.esp32.trustStatus).toBe('UNREGISTERED_DEVICE');
    expect(diagBefore.latestDiagnosticPreview).not.toBeNull();
    expect(orchestrator.getFreshAnalyzerFrame()).toBeNull();

    // Syncing a legacy lowercase registration must match case-insensitively and clear preview without promoting it.
    orchestrator.syncTenantContext({
      organizationId: 'org-dairy-1',
      centerId: 'center-a',
      registeredBridges: [
        {
          deviceId: 'dfarm-esp32-aabbcc112233',
          organizationId: 'org-dairy-1',
          centerId: 'center-a',
          revoked: false,
          paired: true,
        },
      ],
    });
    const diagAfter = orchestrator.getDiagnosticsSnapshot();
    expect(diagAfter.esp32.trustStatus).toBe('VERIFIED_REGISTERED');
    expect(diagAfter.latestDiagnosticPreview).toBeNull();
    expect(orchestrator.getFreshAnalyzerFrame()).toBeNull();

    // Fresh frame after registry sync must be trusted and decoded immediately.
    const verifiedEnv = signEsp32BridgeEnvelope({
      ...unregEnv,
      sequence: 11,
      sentAtMs: 2500,
    });
    emit('dfarmBleDataFrame', {
      address: 'AA:BB:CC:11:22:33',
      base64Payload: encodeAsciiToBase64(`${JSON.stringify(verifiedEnv)}\n`),
    });
    const fresh = orchestrator.getFreshAnalyzerFrame();
    expect(fresh).not.toBeNull();
    expect(fresh?.channels.fat.value).toBe(4.5);
    expect(fresh?.channels.snf.value).toBe(9.6);

    await orchestrator.disconnectEkomilkBridge();
    expect(disconnectedAddr).toBe('AA:BB:CC:11:22:33');
  });

  it('requests runtime permissions, fails closed when CCCD notifications are not confirmed, and captures immediate HEARTBEAT without losing frames', async () => {
    const listeners = new Map<string, Set<(payload: any) => void>>();
    let permissionCalls = 0;
    let allowPermissions = false;
    let cccdConfirmed = false;
    let disconnectCalled = 0;

    const mockEmitter = {
      addListener(eventName: string, cb: (payload: any) => void) {
        if (!listeners.has(eventName)) listeners.set(eventName, new Set());
        listeners.get(eventName)!.add(cb);
        return { remove: () => listeners.get(eventName)?.delete(cb) };
      },
    };
    const emit = (eventName: string, payload: any) => {
      for (const cb of [...(listeners.get(eventName) ?? [])]) cb(payload);
    };

    const hbEnv = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'HEARTBEAT',
      bridgeDeviceId: 'DFARM-ESP32-AABBCC112233',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 50,
      sentAtMs: 1000,
      firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.2.0',
      encoding: 'UTF8_ASCII',
      payload: 'OK',
    });

    const mockNative = {
      async getTransportCapabilities() {
        return {
          bleNativeModuleAvailable: true,
          usbSerialNativeModuleAvailable: false,
          bluetoothPrinterNativeModuleAvailable: false,
          bluetoothEnabled: true,
          hasBleScanPermission: false,
          hasBleConnectPermission: false,
          bleNotificationsSubscribed: cccdConfirmed,
          verifiedOnPhysicalHardware: false,
          activeBleAddress: null,
        };
      },
      async listUsbSerialDevices() {
        return [];
      },
      async scanBleGattDevices() {
        return [];
      },
      async connectBleGattDeviceWithRx(address: string) {
        if (!cccdConfirmed) {
          return {
            connected: true,
            address,
            notificationsSubscribed: false,
            rxCharacteristicAvailable: true,
          };
        }
        // Emit immediate HEARTBEAT right as CCCD confirmation finishes (before connect promise resolves)
        emit('dfarmBleDataFrame', {
          address,
          base64Payload: encodeAsciiToBase64(`${JSON.stringify(hbEnv)}\n`),
        });
        return {
          connected: true,
          address,
          notificationsSubscribed: true,
          rxCharacteristicAvailable: true,
        };
      },
      async connectBleGattDevice(address: string) {
        return { connected: true, address, notificationsSubscribed: cccdConfirmed };
      },
      async disconnectBleDevice() {
        disconnectCalled += 1;
        return true;
      },
      async printEscPosBluetooth() {
        return { printed: false, bytesWritten: 0, verifiedOnPhysicalHardware: false };
      },
    };

    const driver = new AndroidNativeHardwareTransport(
      mockNative,
      mockEmitter,
      async () => {
        permissionCalls += 1;
        return allowPermissions
          ? { granted: true, scanGranted: true, connectGranted: true }
          : {
              granted: false,
              scanGranted: false,
              connectGranted: false,
              error: 'PERMISSION_DENIED: Nearby Devices denied',
            };
      }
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

    // Denied runtime permission blocks scan and connect cleanly
    await expect(orch.scanForEkomilkBridges()).rejects.toThrow('PERMISSION_DENIED');
    await expect(orch.connectEkomilkBridge('AA:BB:CC:11:22:33')).rejects.toThrow(
      'PERMISSION_DENIED'
    );
    expect(permissionCalls).toBe(2);

    // Granted permissions, but CCCD notification confirmation failed -> must fail closed and disconnect
    allowPermissions = true;
    await expect(orch.connectEkomilkBridge('AA:BB:CC:11:22:33')).rejects.toThrow(
      'GATT_CCCD_WRITE_FAILED'
    );
    expect(disconnectCalled).toBe(1);
    expect(orch.getDiagnosticsSnapshot().esp32.notificationsSubscribed).toBe(false);

    // Granted permissions + CCCD confirmed -> immediate HEARTBEAT is captured without race drop
    cccdConfirmed = true;
    await orch.connectEkomilkBridge('AA:BB:CC:11:22:33', 'DDFarm-EKOMILK');
    const snap = orch.getDiagnosticsSnapshot();
    expect(snap.esp32.connectionState).toBe('CONNECTED');
    expect(snap.esp32.notificationsSubscribed).toBe(true);
    expect(snap.esp32.acceptedPackets).toBe(1);
    expect(snap.esp32.lastHeartbeatAtMs).not.toBeNull();
    // HEARTBEAT must NEVER be counted as an analyzer reading
    expect(snap.esp32.analyzerFramesReceived).toBe(0);
    expect(snap.esp32.lastAnalyzerFrameAtMs).toBeNull();
    expect(orch.getFreshAnalyzerFrame()).toBeNull();

    // Mixed-case bridgeDeviceId replay must still be blocked
    const replayLower = {
      ...hbEnv,
      bridgeDeviceId: 'dfarm-esp32-aabbcc112233',
    };
    const replayRes = orch.esp32Bridge.pushBleChunk(`${JSON.stringify(replayLower)}\n`);
    expect(replayRes[0]?.trusted).toBe(false);
    expect(replayRes[0]?.trustStatus).toBe('CRC_FAILED');
    const signedReplayLower = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'HEARTBEAT',
      bridgeDeviceId: 'dfarm-esp32-aabbcc112233',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 50,
      sentAtMs: 1000,
      firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.2.0',
      encoding: 'UTF8_ASCII',
      payload: 'OK',
    });
    const signedReplayRes = orch.esp32Bridge.pushBleChunk(`${JSON.stringify(signedReplayLower)}\n`);
    expect(signedReplayRes[0]?.trusted).toBe(false);
    expect(signedReplayRes[0]?.trustStatus).toBe('REPLAY_SEQUENCE_REJECTED');

    // Duplicate concurrent connect rejected cleanly
    await orch.disconnectEkomilkBridge();
  });

  it('clears partial fragment across unexpected disconnect, reports malformed JSON and overflow, and blocks organization mismatch', async () => {
    const listeners = new Map<string, Set<(payload: any) => void>>();
    const mockEmitter = {
      addListener(eventName: string, cb: (payload: any) => void) {
        if (!listeners.has(eventName)) listeners.set(eventName, new Set());
        listeners.get(eventName)!.add(cb);
        return { remove: () => listeners.get(eventName)?.delete(cb) };
      },
    };
    const emit = (eventName: string, payload: any) => {
      for (const cb of [...(listeners.get(eventName) ?? [])]) cb(payload);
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
          bleNotificationsSubscribed: true,
          verifiedOnPhysicalHardware: false,
          activeBleAddress: null,
        };
      },
      async listUsbSerialDevices() {
        return [];
      },
      async scanBleGattDevices() {
        return [];
      },
      async connectBleGattDeviceWithRx(address: string) {
        return { connected: true, address, notificationsSubscribed: true, rxCharacteristicAvailable: true };
      },
      async connectBleGattDevice(address: string) {
        return { connected: true, address, notificationsSubscribed: true };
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
      organizationId: 'org-A',
      centerId: 'ctr-1',
      nativeTransport: driver,
      registeredBridges: [
        {
          deviceId: 'DFARM-ESP32-AABBCC112233',
          organizationId: 'org-A',
          centerId: 'ctr-1',
          revoked: false,
          paired: true,
        },
        {
          deviceId: 'DFARM-ESP32-OTHERORG',
          organizationId: 'org-B',
          centerId: 'ctr-1',
          revoked: false,
          paired: true,
        },
      ],
    });

    await orch.connectEkomilkBridge('AA:BB:CC:11:22:33', 'DDFarm-EKOMILK');
    // Partial JSON fragment before drop
    emit('dfarmBleDataFrame', {
      address: 'AA:BB:CC:11:22:33',
      base64Payload: encodeAsciiToBase64('{"v":1,"msgType":"HEARTBEAT","partial":'),
    });
    // Unexpected disconnect clears fragment and stops notifications
    emit('dfarmHardwareState', {
      state: 'DISCONNECTED',
      address: 'AA:BB:CC:11:22:33',
    });
    expect(orch.getDiagnosticsSnapshot().esp32.notificationsSubscribed).toBe(false);
    expect(orch.getDiagnosticsSnapshot().esp32.connectionState).toBe('RECONNECTING');

    // Reconnect and send valid frame -> must NOT concatenate old fragment
    const validEnv = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'RAW_SERIAL_FRAME',
      bridgeDeviceId: 'DFARM-ESP32-AABBCC112233',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 201,
      sentAtMs: 5000,
      encoding: 'UTF8_ASCII',
      payload: KAM98_2A_CAPTURED_FIXTURE_29_DIGIT,
    });
    await orch.connectEkomilkBridge('AA:BB:CC:11:22:33', 'DDFarm-EKOMILK');
    emit('dfarmBleDataFrame', {
      address: 'AA:BB:CC:11:22:33',
      base64Payload: encodeAsciiToBase64(`${JSON.stringify(validEnv)}\n`),
    });
    expect(orch.getFreshAnalyzerFrame()?.channels.fat.value).toBe(4.5);

    // Organization mismatch blocked
    const wrongOrgEnv = signEsp32BridgeEnvelope({
      ...validEnv,
      bridgeDeviceId: 'DFARM-ESP32-OTHERORG',
      sequence: 202,
    });
    const wrongOrgRes = orch.esp32Bridge.pushBleChunk(`${JSON.stringify(wrongOrgEnv)}\n`);
    expect(wrongOrgRes[0]?.trusted).toBe(false);
    expect(wrongOrgRes[0]?.trustStatus).toBe('ORGANIZATION_MISMATCH');

    // Malformed JSON and overflow reported cleanly without breaking subsequent valid frame
    const badJson = orch.esp32Bridge.pushBleChunk('{bad json\n');
    expect(badJson[0]?.trustStatus).toBe('MALFORMED_ENVELOPE');

    const overflow = orch.esp32Bridge.pushBleChunk('X'.repeat(17000));
    expect(overflow[0]?.trustStatus).toBe('MALFORMED_ENVELOPE');
    expect(orch.getDiagnosticsSnapshot().esp32.lastErrorCode).toBe('RX_BUFFER_OVERFLOW');

    const afterOverflow = signEsp32BridgeEnvelope({
      ...validEnv,
      sequence: 203,
      sentAtMs: 7000,
    });
    const recovered = orch.esp32Bridge.pushBleChunk(`${JSON.stringify(afterOverflow)}\n`);
    expect(recovered[0]?.trusted).toBe(true);

    await orch.disconnectEkomilkBridge();
  });

  it('rejects duplicate concurrent connectEkomilkBridge calls cleanly', async () => {
    let releaseConnect!: () => void;
    let markConnectStarted!: () => void;
    const connectStarted = new Promise<void>((resolve) => {
      markConnectStarted = resolve;
    });
    const mockNative = {
      async getTransportCapabilities() {
        return {
          bleNativeModuleAvailable: true,
          usbSerialNativeModuleAvailable: false,
          bluetoothPrinterNativeModuleAvailable: false,
          bluetoothEnabled: true,
          hasBleScanPermission: true,
          hasBleConnectPermission: true,
          bleNotificationsSubscribed: true,
          verifiedOnPhysicalHardware: false,
          activeBleAddress: null,
        };
      },
      async listUsbSerialDevices() {
        return [];
      },
      async scanBleGattDevices() {
        return [];
      },
      async connectBleGattDeviceWithRx(address: string) {
        markConnectStarted();
        await new Promise<void>((resolve) => {
          releaseConnect = resolve;
        });
        return { connected: true, address, notificationsSubscribed: true };
      },
      async connectBleGattDevice(address: string) {
        return { connected: true, address, notificationsSubscribed: true };
      },
      async disconnectBleDevice() {
        return true;
      },
      async printEscPosBluetooth() {
        return { printed: false, bytesWritten: 0, verifiedOnPhysicalHardware: false };
      },
    };
    const mockEmitter = {
      addListener: () => ({ remove: () => {} }),
    };
    const driver = new AndroidNativeHardwareTransport(mockNative, mockEmitter);
    const orch = new ExpoHardwareSessionOrchestrator({ nativeTransport: driver });

    const first = orch.connectEkomilkBridge('AA:BB:CC:11:22:33');
    await expect(orch.connectEkomilkBridge('AA:BB:CC:11:22:33')).rejects.toThrow(
      'BLE_CONNECT_IN_PROGRESS'
    );
    await connectStarted;
    releaseConnect();
    await first;
    await orch.disconnectEkomilkBridge();
  });
});
