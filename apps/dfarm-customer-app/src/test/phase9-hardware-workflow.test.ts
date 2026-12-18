import {
  ExpoHardwareSessionOrchestrator,
  detectExpoHardwareCapabilities,
  signEsp32BridgeEnvelope,
} from '../hardware/collectionHardwareService';

describe('Phase 9 — Expo Hardware Orchestrator, Protocol Fixtures & Collection Guards', () => {
  it('honestly reports zero native BLE/USB hardware drivers verified in software-only mode', () => {
    const caps = detectExpoHardwareCapabilities();
    expect(caps.verifiedPhysicalHardwareCount).toBe(0);
    expect(caps.usbSerialNativeModuleAvailable).toBe(false);
    expect(caps.bluetoothPrinterNativeModuleAvailable).toBe(false);
    expect(caps.architectureChain).toContain('EKOMILK_RS232 -> MAX3232 -> ESP32');
  });

  it('decodes fragmented EKOMILK stream chunks, keeps missing fields null instead of zero, and rejects KG->LITERS scale conversion', () => {
    const orchestrator = new ExpoHardwareSessionOrchestrator({
      organizationId: 'org-test',
      centerId: 'center-test',
      registeredBridges: [
        {
          deviceId: 'ESP32-BRIDGE-01',
          organizationId: 'org-test',
          centerId: 'center-test',
          revoked: false,
          paired: true,
        },
      ],
    });

    const p1 = orchestrator.ingestAnalyzerSerialChunk('FAT:4.35 SNF:');
    expect(p1.frames).toHaveLength(0);
    const p2 = orchestrator.ingestAnalyzerSerialChunk('8.62 CLR:28.5\r\n');
    expect(p2.frames).toHaveLength(1);
    expect(p2.frames[0]?.channels.fat.value).toBe(4.35);
    expect(p2.frames[0]?.channels.fat.rawToken).toBe('4.35');
    expect(p2.frames[0]?.channels.addedWater.status).toBe('UNAVAILABLE');
    expect(p2.frames[0]?.channels.addedWater.value).toBeNull();

    // Scale reporting KG when dairy expects LITERS must surface explicit unit mismatch error
    const scaleRes = orchestrator.ingestScaleChunk('WT:11.20 kg STABLE\n', 'LITERS');
    expect(scaleRes.readings).toHaveLength(1);
    expect(scaleRes.unitMismatchError).toContain('Automatic KG/LITERS conversion is disabled');

    // Duplicate packet protection blocks double collection submission for same measurement cycle
    const sig = orchestrator.buildCollectionPacketSignature({
      customerId: 'cust-1',
      shift: 'MORNING',
      scaleSignature: scaleRes.readings[0]?.readingSignature,
      analyzerSignature: p2.frames[0]?.readingSignature,
    });
    expect(sig).toBeTruthy();
    expect(orchestrator.hasSubmittedPacketSignature(sig)).toBe(false);
    orchestrator.markSubmittedPacketSignature(sig);
    expect(orchestrator.hasSubmittedPacketSignature(sig)).toBe(true);
  });

  it('rejects untrusted ESP32 payloads and produces non-PII diagnostics + safe thermal receipt fallback', async () => {
    const orchestrator = new ExpoHardwareSessionOrchestrator({
      organizationId: 'org-1',
      centerId: 'center-1',
      registeredBridges: [
        {
          deviceId: 'ESP32-1',
          organizationId: 'org-1',
          centerId: 'center-1',
          revoked: false,
          paired: true,
        },
      ],
    });

    const validSigned = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'HEARTBEAT',
      bridgeDeviceId: 'ESP32-1',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 1,
      sentAtMs: 1700000000000,
      firmwareVersion: '1.0.5',
      rssiDbm: -62,
      batteryPct: 80,
      payload: 'OK',
    });

    // Tampered payload rejected
    const badResults = orchestrator.esp32Bridge.pushBleChunk(
      `${JSON.stringify({ ...validSigned, payload: 'TAMPERED' })}\n`
    );
    expect(badResults[0]?.trusted).toBe(false);
    expect(badResults[0]?.trustStatus).toBe('CRC_FAILED');

    const okResults = orchestrator.esp32Bridge.pushBleChunk(`${JSON.stringify(validSigned)}\n`);
    expect(okResults[0]?.trusted).toBe(true);

    const sanitizedDiag = orchestrator.toSanitizedBackendDiagnosticsPayload();
    expect(sanitizedDiag.firmwareVersion).toBe('1.0.5');
    expect(sanitizedDiag.signalStrengthRssi).toBe(-62);
    expect(JSON.stringify(sanitizedDiag)).not.toContain('phoneNumber');

    // Unpaired printer returns PRINTER_DISCONNECTED with safe ASCII preview & never claims printed
    const printAttempt = await orchestrator.printCommittedCollectionReceipt({
      collectionId: 'col-123',
      receiptNumber: 'RCP-COL123',
      dairyName: 'Sahyadri Dairy',
      centerName: 'Main Center',
      farmerName: 'किसान पाटील',
      farmerCode: 'F123',
      milkType: 'COW',
      shift: 'MORNING',
      quantity: 10,
      measurementUnit: 'LITERS',
      fatPercentage: 4.2,
      snfPercentage: 8.5,
      degreeClr: 28,
      ratePerUnit: 40,
      totalAmount: 400,
      collectedAtIso: '2026-12-18T06:00:00Z',
      locale: 'mr',
    });
    expect(printAttempt.result.success).toBe(false);
    expect(printAttempt.result.status).toBe('PRINTER_DISCONNECTED');
    expect(printAttempt.result.collectionId).toBe('col-123');
    expect(printAttempt.builtReceiptPreview).toContain('RCP-COL123');
  });
});
