import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import {
  BleGatewayFrameAssembler,
  createRawCaptureRecord,
  getAnalyzerCalibrationCapabilities,
  parseAnalyzerFrameSample,
  parseScaleFrameWithGuards,
  type AnalyzerModelTarget,
  type DecodedAnalyzerReading,
  type RawSerialCaptureRecord,
} from '@dfarm/shared-types'
import {
  ClayAlert,
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
  ClaySelect,
} from '@/components/ui'
import { AlertTriangle, Bluetooth, Cpu, Droplet, ShieldCheck, Usb, WifiOff } from 'lucide-react'
import { createStableIdempotencyKey } from '@/utils/permissions'

const LEGACY_OFFLINE_QUEUE_KEY = 'dfarm_unified_collection_offline_queue_v1'

interface CollectionSubmitPayload {
  idempotencyKey: string
  customerId: string
  customerLabel: string
  milkCategory: 'COW' | 'BUFFALO'
  weightLiters: number
  fatPercentage: number
  snfPercentage?: number | null
  clrDensity?: number | null
  identificationMethod: 'FACE_YUNET_SFACE' | 'RFID_TAG' | 'MANUAL_SEARCH'
}

export const LiveCollectionCounter: React.FC = () => {
  const queryClient = useQueryClient()
  const { user, isOnline } = useAuth()
  const [tab, setTab] = useState<'COUNTER' | 'HARDWARE' | 'CALIBRATION'>('COUNTER')
  const [notice, setNotice] = useState<{ type: 'success' | 'danger' | 'warning'; message: string } | null>(null)

  // Collection Form
  const [customerId, setCustomerId] = useState('')
  const [searchCode, setSearchCode] = useState('')
  const [milkCategory, setMilkCategory] = useState<'COW' | 'BUFFALO'>('COW')
  const [weight, setWeight] = useState('')
  const [fat, setFat] = useState('')
  const [snf, setSnf] = useState('')
  const [clr, setClr] = useState('')
  const [idMethod, setIdMethod] = useState<'MANUAL_SEARCH' | 'RFID_TAG' | 'FACE_YUNET_SFACE'>('MANUAL_SEARCH')
  const [fatOffset, setFatOffset] = useState('0')
  const [snfOffset, setSnfOffset] = useState('0')
  const [ratePreview, setRatePreview] = useState<{
    ratePerLiter: number
    totalAmount: number
    axesMode?: string
    loading?: boolean
    error?: string
  } | null>(null)

  // Hardware & Raw Capture Diagnostics State
  const [analyzerModel, setAnalyzerModel] = useState<AnalyzerModelTarget>('EKOMILK_ULTRA')
  const [baudRate, setBaudRate] = useState(9600)
  const [sampleFrameInput, setSampleFrameInput] = useState('FAT=04.50 SNF=08.60 CLR=29.2 TEMP=25.0 WTR=00.0')
  const [scaleSampleInput, setScaleSampleInput] = useState('ST,GS,+0012.50,KG')
  const [tareWeight, setTareWeight] = useState('0')
  const [bleStatus, setBleStatus] = useState<'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'UNSUPPORTED'>('DISCONNECTED')
  const [bleDeviceName, setBleDeviceName] = useState<string | null>(null)
  const [rawCaptures, setRawCaptures] = useState<RawSerialCaptureRecord[]>([])
  const [lastDecodedAnalyzer, setLastDecodedAnalyzer] = useState<DecodedAnalyzerReading | null>(null)
  const bleAssemblerRef = useRef(new BleGatewayFrameAssembler())
  const prevAnalyzerFrameRef = useRef<{ rawFrame: string; capturedAtMs: number } | null>(null)
  // Synchronous submission lock prevents sub-frame double-clicks before React re-renders (fixes DA-BUG-028)
  const isSubmittingRef = useRef(false)

  const { data: customers = [] } = useQuery({
    queryKey: ['customers'],
    queryFn: () => api.customers.getAll(),
  })

  useEffect(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(LEGACY_OFFLINE_QUEUE_KEY)
      }
    } catch {
      // ignore storage restrictions
    }
  }, [])

  useEffect(() => {
    const qty = Number(weight)
    const fatVal = Number(fat)
    if (!isOnline || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(fatVal) || fatVal < 1.0 || fatVal > 15.0) {
      setRatePreview(null)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      setRatePreview((prev) => ({ ...(prev || { ratePerLiter: 0, totalAmount: 0 }), loading: true, error: undefined }))
      const effectivePreviewFat = Number((fatVal + Number(fatOffset || 0)).toFixed(2))
      const effectivePreviewSnf = snf ? Number((Number(snf) + Number(snfOffset || 0)).toFixed(2)) : null
      api.rateCharts
        .previewRate({
          milkCategory,
          fat: effectivePreviewFat,
          snf: effectivePreviewSnf,
          degreeValue: clr ? Number(clr) : null,
          volume: qty,
          centerId: user?.centerId || undefined,
        })
        .then((res: any) => {
          if (cancelled) return
          const d = res?.data || res
          setRatePreview({
            ratePerLiter: Number(d?.ratePerLiter || 0),
            totalAmount: Number(d?.totalAmount || d?.totalPayable || 0),
            axesMode: d?.axesMode,
            loading: false,
          })
        })
        .catch((err: any) => {
          if (cancelled) return
          setRatePreview({
            ratePerLiter: 0,
            totalAmount: 0,
            loading: false,
            error: err?.message || 'Rate preview unavailable',
          })
        })
    }, 300)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [clr, fat, fatOffset, isOnline, milkCategory, snf, snfOffset, user?.centerId, weight])

  const filteredCustomers = useMemo(() => {
    const q = searchCode.trim().toLowerCase()
    if (!q) return customers
    return customers.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        c.customerCode.toLowerCase().includes(q) ||
        c.mobileNumber.includes(q) ||
        (c.rfidCard?.cardUid || '').toLowerCase().includes(q)
    )
  }, [customers, searchCode])

  const calibrationCaps = useMemo(() => getAnalyzerCalibrationCapabilities(analyzerModel), [analyzerModel])

  const intakeMutation = useMutation({
    mutationFn: async (entry: CollectionSubmitPayload) => {
      const effectiveFat = Number((entry.fatPercentage + Number(fatOffset || 0)).toFixed(2))
      const effectiveSnf = entry.snfPercentage != null ? Number((entry.snfPercentage + Number(snfOffset || 0)).toFixed(2)) : null
      return api.collections.recordIntake({
        customerId: entry.customerId,
        milkCategory: entry.milkCategory,
        weightLiters: entry.weightLiters,
        fatPercentage: effectiveFat,
        snfPercentage: effectiveSnf,
        clrDensity: entry.clrDensity ?? null,
        identificationMethod: entry.identificationMethod,
        deviceId: bleDeviceName || 'UNIFIED_WEB_COUNTER',
        idempotencyKey: entry.idempotencyKey,
        provenance: {
          weightSource: scaleSampleInput && rawCaptures.some((r) => r.deviceType === 'SCALE') ? 'MACHINE' : 'MANUAL',
          fatSource: lastDecodedAnalyzer?.isValid ? 'MACHINE' : 'MANUAL',
          rawAnalyzerFrame: lastDecodedAnalyzer?.rawFrame || null,
          softwareOffsetApplied: Number(fatOffset || 0) !== 0 || Number(snfOffset || 0) !== 0,
        },
      })
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['collectionTransactions'] })
      queryClient.invalidateQueries({ queryKey: ['dashboardSummary'] })
      setWeight('')
      setFat('')
      setSnf('')
      setClr('')
      setRatePreview(null)
      setNotice({
        type: 'success',
        message: `Collection saved (${res?.receiptNumber || res?.data?.transactionCode || 'OK'}). Ledger balance ₹${Number(res?.customerBalanceAfter ?? 0).toFixed(2)}.`,
      })
    },
    onError: (err: any) => {
      const msg = String(err?.message || '')
      if (!navigator.onLine || err?.code === 'OFFLINE_ACTION_BLOCKED' || /failed to fetch|network/i.test(msg)) {
        setNotice({
          type: 'danger',
          message:
            'Network offline: live Web counter fails closed to prevent duplicate or unverified financial entries. Reconnect to save, or use the dedicated Collection Kiosk PWA for queued capture.',
        })
      } else {
        setNotice({ type: 'danger', message: msg || 'Collection intake failed.' })
      }
    },
    onSettled: () => {
      isSubmittingRef.current = false
    },
  })

  const handleCaptureAnalyzerFrame = (rawFrame: string, sourceType: 'ANALYZER' | 'ESP32_BLE' = 'ANALYZER') => {
    const cap = createRawCaptureRecord({
      deviceType: sourceType,
      modelTarget: analyzerModel,
      rawAscii: rawFrame,
      protocolSettings: { baudRate, dataBits: 8, stopBits: 1, parity: 'none' },
      verifiedOnPhysicalHardware: false,
    })
    setRawCaptures((prev) => [cap, ...prev].slice(0, 25))
    const decoded = parseAnalyzerFrameSample(rawFrame, {
      modelTarget: analyzerModel,
      previousFrame: prevAnalyzerFrameRef.current,
      verifiedOnPhysicalHardware: false,
    })
    prevAnalyzerFrameRef.current = { rawFrame, capturedAtMs: Date.now() }
    setLastDecodedAnalyzer(decoded)
    if (decoded.isValid) {
      if (decoded.fat != null) setFat(String(decoded.fat))
      if (decoded.snf != null) setSnf(String(decoded.snf))
      if (decoded.clrDensity != null) setClr(String(decoded.clrDensity))
    }
  }

  const handleCaptureScaleFrame = (rawFrame: string) => {
    const cap = createRawCaptureRecord({
      deviceType: 'SCALE',
      modelTarget: 'DIGITAL_SCALE',
      rawAscii: rawFrame,
      protocolSettings: { baudRate: 4800, dataBits: 8, stopBits: 1, parity: 'none' },
      verifiedOnPhysicalHardware: false,
    })
    setRawCaptures((prev) => [cap, ...prev].slice(0, 25))
    const decoded = parseScaleFrameWithGuards(rawFrame, { tareWeight: Number(tareWeight || 0) })
    if (decoded.isValid) {
      setWeight(String(decoded.netWeight))
      setNotice({ type: 'success', message: `Stable net weight accepted: ${decoded.netWeight} ${decoded.unit} (Tare: ${decoded.tareWeight}).` })
    } else {
      setNotice({ type: 'warning', message: decoded.malformedReason || 'Scale reading rejected.' })
    }
  }

  const handleConnectBleGateway = async () => {
    const navAny = navigator as any
    if (!navAny?.bluetooth) {
      setBleStatus('UNSUPPORTED')
      setNotice({ type: 'danger', message: 'Web Bluetooth is not supported in this browser. Use Chrome on Android/Desktop or pair over ESP32 BLE GATT.' })
      return
    }
    try {
      setBleStatus('CONNECTING')
      const device = await navAny.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: ['6e400001-b5a3-f393-e0a9-e50e24dcca9e'], // Nordic UART GATT Service on ESP32
      })
      const server = await device.gatt.connect()
      setBleDeviceName(device.name || 'ESP32 BLE Gateway')
      setBleStatus('CONNECTED')
      try {
        const service = await server.getPrimaryService('6e400001-b5a3-f393-e0a9-e50e24dcca9e')
        const rxChar = await service.getCharacteristic('6e400003-b5a3-f393-e0a9-e50e24dcca9e')
        await rxChar.startNotifications()
        rxChar.addEventListener('characteristicvaluechanged', (evt: any) => {
          const text = new TextDecoder().decode(evt.target.value)
          const frames = bleAssemblerRef.current.pushChunk(text)
          for (const frame of frames) {
            handleCaptureAnalyzerFrame(frame, 'ESP32_BLE')
          }
        })
      } catch {
        setNotice({ type: 'warning', message: 'Connected to BLE device, waiting on Nordic UART GATT service.' })
      }
    } catch (err: any) {
      setBleStatus('DISCONNECTED')
      setNotice({ type: 'danger', message: err?.message || 'BLE pairing cancelled or failed.' })
    }
  }

  return (
    <div className="space-y-6 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-[#211B18] tracking-tight flex items-center gap-2">
            <Droplet className="text-[#FF6A00]" /> Live Milk Collection &amp; Hardware Desk
          </h1>
          <p className="text-xs text-[#817A75] mt-1">
            Touch-friendly collection intake, durable offline queue, ESP32/MAX3232 raw-frame diagnostics &amp; strict calibration separation
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ClayButton size="sm" variant={tab === 'COUNTER' ? 'primary' : 'ghost'} onClick={() => setTab('COUNTER')}>
            Collection Desk
          </ClayButton>
          <ClayButton size="sm" variant={tab === 'HARDWARE' ? 'primary' : 'ghost'} onClick={() => setTab('HARDWARE')} leftIcon={<Cpu size={14} />}>
            AMCU / BLE Diagnostics
          </ClayButton>
          <ClayButton size="sm" variant={tab === 'CALIBRATION' ? 'primary' : 'ghost'} onClick={() => setTab('CALIBRATION')} leftIcon={<ShieldCheck size={14} />}>
            Calibration Policy
          </ClayButton>
        </div>
      </div>

      {notice && <ClayAlert type={notice.type} message={notice.message} />}

      {tab === 'COUNTER' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <ClayCard className="p-5 lg:col-span-2 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <ClayInput
                label="Quick Search Farmer (Code / Name / Mobile / RFID)"
                placeholder="Type F-101, name, or scan RFID UID..."
                value={searchCode}
                onChange={(e) => {
                  const val = e.target.value
                  setSearchCode(val)
                  const exactRfid = customers.find((c) => (c.rfidCard?.cardUid || '').toLowerCase() === val.trim().toLowerCase())
                  if (exactRfid) {
                    setCustomerId(exactRfid.id)
                    setIdMethod('RFID_TAG')
                  }
                }}
              />
              <ClaySelect
                label="Select Verified Farmer"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                options={[
                  { label: '-- Select Farmer --', value: '' },
                  ...filteredCustomers.map((c) => ({ label: `${c.customerCode} — ${c.fullName}`, value: c.id })),
                ]}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMilkCategory('COW')}
                className={`py-3 rounded-xl border font-bold text-sm cursor-pointer ${
                  milkCategory === 'COW' ? 'border-[#FF6A00] bg-[#FFF5EE] text-[#FF6A00]' : 'border-[#F1E7E0] text-[#817A75]'
                }`}
              >
                Cow Milk
              </button>
              <button
                type="button"
                onClick={() => setMilkCategory('BUFFALO')}
                className={`py-3 rounded-xl border font-bold text-sm cursor-pointer ${
                  milkCategory === 'BUFFALO' ? 'border-[#FF6A00] bg-[#FFF5EE] text-[#FF6A00]' : 'border-[#F1E7E0] text-[#817A75]'
                }`}
              >
                Buffalo Milk
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (isSubmittingRef.current || intakeMutation.isPending || !isOnline || !customerId) {
                  return
                }
                isSubmittingRef.current = true
                const cust = customers.find((c) => c.id === customerId)
                intakeMutation.mutate({
                  idempotencyKey: createStableIdempotencyKey('UCOLL', [
                    user?.dairyId,
                    customerId,
                    milkCategory,
                    weight,
                    fat,
                  ]),
                  customerId,
                  customerLabel: cust ? `${cust.customerCode} (${cust.fullName})` : customerId,
                  milkCategory,
                  weightLiters: Number(weight),
                  fatPercentage: Number(fat),
                  snfPercentage: snf ? Number(snf) : null,
                  clrDensity: clr ? Number(clr) : null,
                  identificationMethod: idMethod,
                })
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
                <ClayInput label="Qty (Liters/KG)" type="number" step="0.01" min="0.1" value={weight} onChange={(e) => setWeight(e.target.value)} required />
                <ClayInput label="FAT %" type="number" step="0.1" min="1.5" max="15" value={fat} onChange={(e) => setFat(e.target.value)} required />
                <ClayInput label="SNF % (Optional for FAT-only)" type="number" step="0.1" value={snf} onChange={(e) => setSnf(e.target.value)} />
                <ClayInput label="CLR / Degree" type="number" step="0.1" value={clr} onChange={(e) => setClr(e.target.value)} />
              </div>

              {(Number(fatOffset || 0) !== 0 || Number(snfOffset || 0) !== 0) && (
                <ClayAlert
                  type="warning"
                  message={`App Software Offset active: FAT ${Number(fatOffset) >= 0 ? '+' : ''}${fatOffset}, SNF ${Number(snfOffset) >= 0 ? '+' : ''}${snfOffset}. Physical analyzer EEPROM is untouched.`}
                />
              )}

              {ratePreview && (
                <div className="p-3 rounded-xl border border-[#DDE9DC] bg-[#F7F5EB] text-xs flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#173F33]">
                    Server Rate Preview {ratePreview.axesMode ? `(${ratePreview.axesMode})` : ''}:
                  </span>
                  {ratePreview.loading ? (
                    <span className="text-[#4B6358]">Calculating from backend rate chart...</span>
                  ) : ratePreview.error ? (
                    <span className="text-amber-700 font-medium">{ratePreview.error}</span>
                  ) : (
                    <span className="font-black text-[#173F33]">
                      ₹{ratePreview.ratePerLiter.toFixed(2)}/L • Payable ₹{ratePreview.totalAmount.toFixed(2)}
                    </span>
                  )}
                </div>
              )}

              <ClayButton
                type="submit"
                variant="primary"
                size="lg"
                className="w-full"
                isLoading={intakeMutation.isPending}
                disabled={!isOnline || !customerId || intakeMutation.isPending}
              >
                {isOnline ? 'Save Milk Collection & Post to Ledger' : 'Offline — Reconnect to Save Collection'}
              </ClayButton>
            </form>
          </ClayCard>

          <ClayCard className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm">Server-Authoritative Sync Policy</h3>
              <WifiOff size={16} className="text-[#4B6358]" />
            </div>
            <p className="text-xs text-[#4B6358] leading-relaxed">
              Web portal collection submissions post directly to the backend ledger with idempotency protection and never persist unencrypted financial records to browser localStorage. For disconnected village kiosks, use the dedicated Collection PWA (dfarm_collection_local_db v4).
            </p>
            {!isOnline && (
              <ClayAlert
                type="warning"
                message="You are currently offline. Live counter submissions and rate previews fail closed until connectivity returns."
              />
            )}
          </ClayCard>
        </div>
      )}

      {tab === 'HARDWARE' && (
        <div className="space-y-4">
          <ClayAlert
            type="warning"
            message="Hardware Protocol Notice: EKOMILK Ultra & MILKANA KAM98-2A require MAX3232 RS232-to-TTL level shifting before ESP32 UART. Do not connect raw RS232 voltage to ESP32 GPIO. Parsers are marked EXPERIMENTAL until verified with captured samples."
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ClayCard className="p-4 space-y-3">
              <h3 className="font-bold text-sm flex items-center gap-2"><Bluetooth size={16} className="text-blue-600" /> ESP32 BLE GATT Gateway &amp; Analyzer Capture</h3>
              <div className="flex flex-wrap items-center gap-2">
                <ClayButton size="sm" variant="primary" onClick={handleConnectBleGateway} leftIcon={<Bluetooth size={14} />}>
                  Pair ESP32 BLE Gateway
                </ClayButton>
                <ClayBadge variant={bleStatus === 'CONNECTED' ? 'approved' : 'neutral'}>
                  {bleStatus} {bleDeviceName ? `(${bleDeviceName})` : ''}
                </ClayBadge>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <ClaySelect
                  label="Analyzer Model Target"
                  value={analyzerModel}
                  onChange={(e) => setAnalyzerModel(e.target.value as AnalyzerModelTarget)}
                  options={[
                    { label: 'EKOMILK Ultra (Unverified)', value: 'EKOMILK_ULTRA' },
                    { label: 'MILKANA KAM98-2A (Unverified)', value: 'MILKANA_KAM98_2A' },
                    { label: 'Generic ASCII Stream', value: 'GENERIC_ASCII' },
                  ]}
                />
                <ClayInput label="Test Baud Rate" type="number" value={String(baudRate)} onChange={(e) => setBaudRate(Number(e.target.value || 9600))} />
              </div>
              <ClayInput label="Test / Captured Analyzer Raw Frame" value={sampleFrameInput} onChange={(e) => setSampleFrameInput(e.target.value)} />
              <ClayButton size="sm" variant="secondary" onClick={() => handleCaptureAnalyzerFrame(sampleFrameInput)} leftIcon={<Usb size={14} />}>
                Capture &amp; Parse Frame (Preserve Raw Hex)
              </ClayButton>

              {lastDecodedAnalyzer && (
                <div className="p-3 bg-[#FCF8F5] rounded-xl border border-[#F1E7E0] text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="font-bold">Decoded ({lastDecodedAnalyzer.protocolStatus})</span>
                    <ClayBadge variant={lastDecodedAnalyzer.isValid ? 'approved' : 'rejected'}>
                      {lastDecodedAnalyzer.isValid ? 'PARSED' : lastDecodedAnalyzer.malformedReason}
                    </ClayBadge>
                  </div>
                  <p>FAT: {lastDecodedAnalyzer.fat ?? '—'} | SNF: {lastDecodedAnalyzer.snf ?? '—'} | CLR: {lastDecodedAnalyzer.clrDensity ?? '—'} | Water: {lastDecodedAnalyzer.addedWaterPercentage ?? '—'}%</p>
                  <p className="font-mono text-[10px] text-[#817A75]">HEX: {lastDecodedAnalyzer.rawHex}</p>
                </div>
              )}
            </ClayCard>

            <ClayCard className="p-4 space-y-3">
              <h3 className="font-bold text-sm">Digital Scale Stability &amp; Tare Guard</h3>
              <div className="grid grid-cols-2 gap-2">
                <ClayInput label="Tare Weight (KG/L)" type="number" step="0.01" value={tareWeight} onChange={(e) => setTareWeight(e.target.value)} />
                <ClayInput label="Scale Raw Frame" value={scaleSampleInput} onChange={(e) => setScaleSampleInput(e.target.value)} />
              </div>
              <ClayButton size="sm" variant="secondary" onClick={() => handleCaptureScaleFrame(scaleSampleInput)}>
                Validate &amp; Apply Scale Frame
              </ClayButton>
              <div className="border-t border-[#F1E7E0] pt-3">
                <h4 className="font-bold text-xs mb-1.5">Unmodified Raw Capture Buffer ({rawCaptures.length})</h4>
                <div className="max-h-40 overflow-y-auto space-y-1.5 font-mono text-[10px]">
                  {rawCaptures.length === 0 ? <p className="text-[#817A75]">No frames captured yet.</p> : rawCaptures.map((r) => (
                    <div key={r.id} className="p-2 bg-slate-900 text-emerald-300 rounded">
                      [{r.deviceType} @ {r.protocolSettings.baudRate}] {r.rawAscii}
                    </div>
                  ))}
                </div>
              </div>
            </ClayCard>
          </div>
        </div>
      )}

      {tab === 'CALIBRATION' && (
        <div className="space-y-4">
          {calibrationCaps.map((cap) => (
            <ClayCard key={cap.mode} className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-black text-base text-[#211B18] flex items-center gap-2">
                  {cap.status === 'BLOCKED_UNVERIFIED_PROTOCOL' ? <AlertTriangle className="text-red-600" size={18} /> : <ShieldCheck className="text-emerald-600" size={18} />}
                  {cap.title}
                </h3>
                <ClayBadge variant={cap.status === 'AVAILABLE' ? 'approved' : 'rejected'}>{cap.status}</ClayBadge>
              </div>
              <p className="text-xs text-[#817A75]">{cap.description}</p>
              {cap.blockerReason && <ClayAlert type="danger" message={cap.blockerReason} />}
              {cap.mode === 'APP_SOFTWARE_OFFSET' && (
                <div className="grid grid-cols-2 gap-3 max-w-md pt-2">
                  <ClayInput label="App FAT Software Offset (%)" type="number" step="0.05" value={fatOffset} onChange={(e) => setFatOffset(e.target.value)} />
                  <ClayInput label="App SNF Software Offset (%)" type="number" step="0.05" value={snfOffset} onChange={(e) => setSnfOffset(e.target.value)} />
                </div>
              )}
            </ClayCard>
          ))}
        </div>
      )}
    </div>
  )
}
