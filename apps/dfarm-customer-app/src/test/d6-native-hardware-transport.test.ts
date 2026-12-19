import { selectPrimaryNearestFace } from '../face-ai/yunet-detector';
import {
  AndroidNativeHardwareTransport,
  ESP32_NORDIC_UART_PROFILE,
  ExpoHardwareSessionOrchestrator,
  detectExpoHardwareCapabilities,
  signEsp32BridgeEnvelope,
} from '../hardware/collectionHardwareService';
import type { YuNetFaceDetection } from '../types/face';

function makeFace(x: number, y: number, w: number, h: number, confidence: number): YuNetFaceDetection {
  return {
    boundingBox: { x, y, width: w, height: h },
    landmarks: {
      rightEye: { x: x + w * 0.3, y: y + h * 0.35 },
      leftEye: { x: x + w * 0.7, y: y + h * 0.35 },
      noseTip: { x: x + w * 0.5, y: y + h * 0.55 },
      rightMouthCorner: { x: x + w * 0.35, y: y + h * 0.75 },
      leftMouthCorner: { x: x + w * 0.65, y: y + h * 0.75 },
    },
    confidence,
  };
}

describe('D6 — Native Android Hardware Transports, Failure Recovery & Nearest-Face Policy', () => {
  it('fails closed when native Android transport is unlinked and exposes real capabilities when linked', async () => {
    const unlinked = new AndroidNativeHardwareTransport(null);
    expect(unlinked.isLinked()).toBe(false);
    const unlinkedCaps = detectExpoHardwareCapabilities(unlinked);
    expect(unlinkedCaps.usbSerialNativeModuleAvailable).toBe(false);
    expect(unlinkedCaps.bluetoothPrinterNativeModuleAvailable).toBe(false);
    expect(unlinkedCaps.verifiedPhysicalHardwareCount).toBe(0);

    await expect(unlinked.scanBleGattDevices()).rejects.toThrow('NATIVE_TRANSPORT_UNAVAILABLE');
    await expect(unlinked.listUsbSerialDevices()).rejects.toThrow('NATIVE_TRANSPORT_UNAVAILABLE');

    const mockNative = {
      async getTransportCapabilities() {
        return {
          bleNativeModuleAvailable: true,
          usbSerialNativeModuleAvailable: true,
          bluetoothPrinterNativeModuleAvailable: true,
          bluetoothEnabled: false,
          hasBleScanPermission: false,
          hasBleConnectPermission: false,
          verifiedOnPhysicalHardware: false,
          activeBleAddress: null,
        };
      },
      async listUsbSerialDevices() {
        throw new Error('USB_HOST_UNSUPPORTED: No OTG host adapter attached');
      },
      async scanBleGattDevices() {
        throw new Error('PERMISSION_DENIED: BLUETOOTH_SCAN not granted');
      },
      async connectBleGattDevice() {
        throw new Error('BLUETOOTH_DISABLED: Bluetooth is off');
      },
      async disconnectBleDevice() {
        return true;
      },
      async printEscPosBluetooth() {
        throw new Error('PRINTER_CONNECT_FAILED: Socket timeout');
      },
    };

    const linked = new AndroidNativeHardwareTransport(mockNative);
    expect(linked.isLinked()).toBe(true);
    const caps = await linked.getCapabilities();
    expect(caps.bleNativeModuleAvailable).toBe(true);
    expect(caps.verifiedOnPhysicalHardware).toBe(false);

    await expect(linked.scanBleGattDevices()).rejects.toThrow('PERMISSION_DENIED');
    await expect(
      linked.connectBleGattDevice(
        'AA:BB:CC:DD:EE:FF',
        ESP32_NORDIC_UART_PROFILE.serviceUuid,
        ESP32_NORDIC_UART_PROFILE.txCharacteristicUuid
      )
    ).rejects.toThrow('BLUETOOTH_DISABLED');
    await expect(linked.listUsbSerialDevices()).rejects.toThrow('USB_HOST_UNSUPPORTED');
    await expect(linked.printEscPosBluetooth('11:22:33:44:55:66', 'G0A=')).rejects.toThrow(
      'PRINTER_CONNECT_FAILED'
    );
  });

  it('handles partial/malformed serial frames, wrong device tenant/center mapping, unit mismatch & reconnect', async () => {
    const orchestrator = new ExpoHardwareSessionOrchestrator({
      organizationId: 'org-A',
      centerId: 'center-1',
      registeredBridges: [
        {
          deviceId: 'ESP32-BRIDGE-A1',
          organizationId: 'org-A',
          centerId: 'center-1',
          revoked: false,
          paired: true,
        },
        {
          deviceId: 'ESP32-BRIDGE-OTHER-CENTER',
          organizationId: 'org-A',
          centerId: 'center-999',
          revoked: false,
          paired: true,
        },
      ],
    });

    // Wrong center bridge message must be rejected
    const wrongCenterPacket = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'HEARTBEAT',
      bridgeDeviceId: 'ESP32-BRIDGE-OTHER-CENTER',
      organizationId: 'org-A',
      centerId: 'center-999',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 1,
      sentAtMs: 1700000001000,
      payload: 'OK',
    });
    const wrongCenterRes = orchestrator.esp32Bridge.pushBleChunk(
      `${JSON.stringify(wrongCenterPacket)}\n`
    );
    expect(wrongCenterRes[0]?.trusted).toBe(false);
    expect(wrongCenterRes[0]?.trustStatus).toBe('CENTER_MISMATCH');

    // Partial/malformed analyzer bytes rejected cleanly without crashing
    const partial = orchestrator.ingestAnalyzerSerialChunk('FAT=4.');
    expect(partial.frames).toHaveLength(0);
    const corrupted = orchestrator.ingestAnalyzerSerialChunk('\x00\x01\x7f\r\n');
    expect(corrupted.rejected.length).toBeGreaterThanOrEqual(1);

    // Valid reconnect sequence succeeds and preserves Added Water when present
    const res1 = orchestrator.ingestAnalyzerSerialChunk('FAT=05.10 SNF=08.90 WATER=01.20\r\n');
    const res2 = orchestrator.ingestAnalyzerSerialChunk('FAT=05.10 SNF=08.90 WATER=01.20\r\n');
    expect(res2.frames).toHaveLength(1);
    expect(res2.frames[0]?.channels.addedWater.value).toBe(1.2);

    // Scale unit mismatch (KG vs LITERS) flagged explicitly
    const mismatch = orchestrator.ingestScaleChunk('WT:9.50 KG STABLE\n', 'LITERS');
    expect(mismatch.unitMismatchError).toContain('Automatic KG/LITERS conversion is disabled');

    // Printer disconnected yields safe preview without faking print success
    const receiptRes = await orchestrator.printCommittedCollectionReceipt({
      collectionId: 'col-99',
      receiptNumber: 'RCP-099',
      dairyName: 'Test Dairy',
      centerName: 'Center 1',
      farmerCode: 'F101',
      farmerName: 'Farmer A',
      shift: 'MORNING',
      milkType: 'BUFFALO',
      measurementUnit: 'LITERS',
      quantity: 9.5,
      fatPercentage: 5.1,
      snfPercentage: 8.9,
      ratePerUnit: 55,
      totalAmount: 522.5,
      collectedAtIso: '2026-03-15T06:15:00.000Z',
    });
    expect(receiptRes.result.success).toBe(false);
    expect(receiptRes.result.status).toBe('PRINTER_DISCONNECTED');
    expect(receiptRes.result.verifiedOnPhysicalHardware).toBe(false);
    expect(receiptRes.builtReceiptPreview).toContain('RCP-099');
  });

  it('enforces single-target nearest-face selection and never matches background bystanders', () => {
    const backgroundFace = makeFace(10, 10, 60, 60, 0.98);
    const foregroundFarmerFace = makeFace(120, 80, 190, 210, 0.91);
    const lowConfidenceNoise = makeFace(50, 50, 300, 300, 0.42);

    const selected = selectPrimaryNearestFace([
      backgroundFace,
      foregroundFarmerFace,
      lowConfidenceNoise,
    ]);
    expect(selected?.boundingBox.width).toBe(190);
    expect(selected?.boundingBox.height).toBe(210);
  });
});
