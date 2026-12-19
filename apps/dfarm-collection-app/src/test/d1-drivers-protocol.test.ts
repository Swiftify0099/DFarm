import { describe, it, expect, beforeEach } from 'vitest'
import { ScaleDriver } from '@/drivers/ScaleDriver'
import { MilkAnalyzerDriver } from '@/drivers/MilkAnalyzerDriver'
import { normalizeScaleUnit, resolveExpectedScaleUnit } from '@dfarm/shared-types'

describe('D1.5 & D1.6 — ScaleDriver unit safety and MilkAnalyzerDriver baud configuration', () => {
  let scale: ScaleDriver
  let analyzer: MilkAnalyzerDriver

  beforeEach(() => {
    scale = new ScaleDriver()
    analyzer = new MilkAnalyzerDriver()
  })

  describe('ScaleDriver unit normalization & validation (D1.5)', () => {
    it('normalizes supported mass and volume units strictly without implicit conversion', () => {
      expect(normalizeScaleUnit('KG')).toBe('KG')
      expect(normalizeScaleUnit('kgs')).toBe('KG')
      expect(normalizeScaleUnit('kilogram')).toBe('KG')
      expect(normalizeScaleUnit('L')).toBe('LITERS')
      expect(normalizeScaleUnit('LTR')).toBe('LITERS')
      expect(normalizeScaleUnit('lt')).toBe('LITERS')
      expect(normalizeScaleUnit('litre')).toBe('LITERS')
      expect(normalizeScaleUnit('LITERS')).toBe('LITERS')
      expect(normalizeScaleUnit('LB')).toBe('UNKNOWN')
      expect(normalizeScaleUnit('GAL')).toBe('UNKNOWN')
      expect(normalizeScaleUnit('')).toBe('UNKNOWN')
      expect(resolveExpectedScaleUnit({ pricingUnit: 'PER_KG' })).toBe('KG')
      expect(resolveExpectedScaleUnit({ pricingUnit: 'PER_LITER' })).toBe('LITERS')
    })

    it('preserves L, LTR, and KG readings across standard, compact, and simple formats', () => {
      const r1 = scale.parseFrame('12.50 L')
      expect(r1).not.toBeNull()
      expect(r1?.normalizedValue).toBe(12.5)
      expect(r1?.normalizedUnit).toBe('LITERS')
      expect(r1?.unit).toBe('LITERS')

      const r2 = scale.parseFrame('12.50 LTR')
      expect(r2).not.toBeNull()
      expect(r2?.normalizedValue).toBe(12.5)
      expect(r2?.normalizedUnit).toBe('LITERS')
      expect(r2?.unit).toBe('LITERS')

      const r3 = scale.parseFrame('12.50 KG')
      expect(r3).not.toBeNull()
      expect(r3?.normalizedValue).toBe(12.5)
      expect(r3?.normalizedUnit).toBe('KG')
      expect(r3?.unit).toBe('KG')

      const r4 = scale.parseFrame('ST,GS,+0015.250,LTR')
      expect(r4?.unit).toBe('LITERS')
      expect(r4?.weight).toBe(15.25)
      expect(r4?.isStable).toBe(true)

      const r5 = scale.parseFrame('=0010(L)')
      expect(r5?.unit).toBe('LITERS')
      expect(r5?.weight).toBe(10)

      const r6 = scale.parseFrame('8kg US')
      expect(r6?.unit).toBe('KG')
      expect(r6?.weight).toBe(8)
      expect(r6?.isStable).toBe(false)
    })

    it('rejects missing units, unknown units, negative/impossible values, and malformed frames', () => {
      expect(scale.parseFrame('12.50')).toBeNull()
      expect(scale.getLastRejectedDiagnostic()?.reasonCode).toBe('MISSING_UNIT')

      expect(scale.parseFrame('ST,GS,+0012.50,LB')).toBeNull()
      expect(scale.getLastRejectedDiagnostic()?.reasonCode).toBe('UNKNOWN_UNIT')

      expect(scale.parseFrame('12.50 GAL')).toBeNull()
      expect(scale.getLastRejectedDiagnostic()?.reasonCode).toBe('UNKNOWN_UNIT')

      expect(scale.parseFrame('=0012.50(OZ)')).toBeNull()
      expect(scale.getLastRejectedDiagnostic()?.reasonCode).toBe('UNKNOWN_UNIT')

      expect(scale.parseFrame('-2.50 KG')).toBeNull()
      expect(scale.getLastRejectedDiagnostic()?.reasonCode).toBe('NEGATIVE_OR_IMPOSSIBLE')

      expect(scale.parseFrame('250000 KG')).toBeNull()
      expect(scale.getLastRejectedDiagnostic()?.reasonCode).toBe('NEGATIVE_OR_IMPOSSIBLE')

      expect(scale.parseFrame('ST,GS,abc,KG')).toBeNull()
      expect(scale.getLastRejectedDiagnostic()?.reasonCode).toBe('MALFORMED_FRAME')

      expect(scale.parseFrame('12.50\x00KG')).toBeNull()
      expect(scale.getLastRejectedDiagnostic()?.reasonCode).toBe('NON_PRINTABLE_BYTES')
    })

    it('enforces tare net-weight safety and blocks KG/LITERS unit mismatches', () => {
      scale.setTareWeight(2.5)
      const net = scale.parseFrame('12.50 KG')
      expect(net?.grossWeight).toBe(12.5)
      expect(net?.tareWeight).toBe(2.5)
      expect(net?.netWeight).toBe(10)

      expect(scale.parseFrame('1.00 KG')).toBeNull()
      expect(scale.getLastRejectedDiagnostic()?.reasonCode).toBe('NEGATIVE_OR_IMPOSSIBLE')

      scale.setTareWeight(0)
      scale.setExpectedUnit('LITERS')
      expect(scale.parseFrame('12.50 KG')).toBeNull()
      expect(scale.getLastRejectedDiagnostic()?.reasonCode).toBe('UNIT_MISMATCH')
      expect(scale.parseFrame('12.50 LTR')?.unit).toBe('LITERS')
    })

    it('reassembles partial serial chunks and suppresses duplicate frames in debounce window', () => {
      expect(scale.ingestSerialChunk('ST,GS,+00', 1000)).toHaveLength(0)
      const accepted = scale.ingestSerialChunk('12.50,KG\r\n', 1010)
      expect(accepted).toHaveLength(1)
      expect(accepted[0]?.weight).toBe(12.5)

      const dup = scale.ingestSerialChunk('ST,GS,+0012.50,KG\r\n', 1500)
      expect(dup).toHaveLength(0)
      expect(scale.getLastRejectedDiagnostic()?.reasonCode).toBe('DUPLICATE_FRAME')

      const afterWindow = scale.ingestSerialChunk('ST,GS,+0012.50,KG\r\n', 3000)
      expect(afterWindow).toHaveLength(1)
    })
  })

  describe('MilkAnalyzerDriver explicit baud rate & frame integrity (D1.6)', () => {
    it('does not assume 19200 as a verified EKOMILK default and blocks connecting without explicit baud rate', async () => {
      const settings = analyzer.getProtocolSettings()
      expect(settings.baudRate).toBeNull()
      expect(settings.configurationSource).toBe('UNCONFIGURED')

      const ok = await analyzer.connect()
      expect(ok).toBe(false)
      expect(analyzer.getDiagnostics().lastConnectionError?.code).toBe('BAUD_RATE_REQUIRED')
    })

    it('rejects unknown analyzer model targets cleanly', async () => {
      const ok = await analyzer.connect(9600, 'UNKNOWN_OEM_MODEL' as any)
      expect(ok).toBe(false)
      expect(analyzer.getDiagnostics().lastConnectionError?.code).toBe('UNSUPPORTED_MODEL')
    })

    it('preserves Added Water only when genuinely reported and never fabricates it', () => {
      const withWater = analyzer.parseFrame('FAT=04.20 SNF=08.60 CLR=29.20 WATER=02.50 TEMP=24.8')
      expect(withWater).not.toBeNull()
      expect(withWater?.addedWaterPercentage).toBe(2.5)
      expect(withWater?.protocolStatus).toBe('MODEL_PROTOCOL_UNVERIFIED_EXPERIMENTAL')
      expect(withWater?.verifiedOnPhysicalHardware).toBe(false)

      const withoutWater = analyzer.parseFrame('FAT=04.20 SNF=08.60 CLR=29.20 TEMP=24.8')
      expect(withoutWater).not.toBeNull()
      expect(withoutWater?.addedWaterPercentage).toBeNull()

      analyzer.setModelTarget('GENERIC_ASCII')
      const generic = analyzer.parseFrame('FAT=04.50 SNF=08.70 H2O=01.20')
      expect(generic?.addedWaterPercentage).toBe(1.2)
      expect(generic?.protocolStatus).toBe('GENERIC_ASCII_SUPPORTED')
    })

    it('preserves raw captures before parsing, rejects garbled/incomplete frames, and reassembles chunks', () => {
      analyzer.configureSerialSettings({
        modelTarget: 'EKOMILK_ULTRA',
        baudRate: 9600,
        source: 'OPERATOR_SELECTED',
      })

      expect(analyzer.ingestSerialChunk('FAT=04.')).toHaveLength(0)
      const parsed = analyzer.ingestSerialChunk('20 SNF=08.70\r\n')
      expect(parsed).toHaveLength(1)
      expect(parsed[0]?.fat).toBe(4.2)

      // Raw capture recorded before parsing
      expect(analyzer.getRawCaptures()[0]?.rawAscii).toBe('FAT=04.20 SNF=08.70')
      expect(analyzer.getRawCaptures()[0]?.protocolSettings.baudRate).toBe(9600)

      // Garbled bytes are preserved in raw capture and rejected
      const garbled = analyzer.ingestSerialChunk('\x00\x02\x1bBAD\r\n')
      expect(garbled).toHaveLength(0)
      expect(analyzer.getDiagnostics().lastConnectionError?.code).toBe('GARBLED_SERIAL_BYTES')

      // Incomplete frame (< 5 bytes) rejected
      expect(analyzer.parseFrame('FAT')).toBeNull()
      expect(analyzer.getDiagnostics().lastConnectionError?.code).toBe('INCOMPLETE_FRAME')
    })
  })
})
