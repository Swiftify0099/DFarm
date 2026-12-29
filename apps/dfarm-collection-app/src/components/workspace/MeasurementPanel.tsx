import React, { useEffect, useRef, useState } from 'react'
import { useHardware } from '@/context/HardwareContext'
import { ClayCard, ClayButton } from '@/components/ui'
import { ReadingCard } from './ReadingCard'
import {
  Scale,
  Droplet,
  Sparkles,
  AlertCircle,
  RefreshCw,
  Calculator,
  FlaskConical,
  ClipboardList,
  Edit3,
  Bluetooth,
  BluetoothOff,
  ShieldAlert,
} from 'lucide-react'
import {
  deriveSnfFromClrAndFat,
  deriveClrFromSnfAndFat,
  evaluateEkomilkMilkCollectionSuitability,
  resolveCategoryMeasurementRequirements,
  selectActiveRateChartForCategory,
} from '@dfarm/shared-types'
import { classifyEsp32PipelineStage } from '@/drivers/Esp32BleGatewayDriver'

export const MeasurementPanel: React.FC = () => {
  const {
    measurements,
    measurementProvenance,
    setMeasurementProvenance,
    updateMeasurements,
    tareScale,
    snfFormula,
    measurementConfig,
    rateCharts,
    dairyRateChartsStatus,
    serverTimeContext,
    rateSyncStatus,
    collectionWorkflowState,
    activeAttempt,
    esp32GatewayState,
    connectEsp32Analyzer,
    disconnectEsp32Analyzer,
    refreshEsp32TrustRegistry,
  } = useHardware()

  const activeCategory = (measurements.milkCategory || 'COW') as 'COW' | 'BUFFALO'
  const hasRateChartsMap = rateCharts !== undefined && rateCharts !== null
  const chartCandidates = hasRateChartsMap
    ? rateCharts?.[activeCategory]
      ? [rateCharts[activeCategory]!]
      : Array.isArray(dairyRateChartsStatus)
      ? dairyRateChartsStatus.filter(
          (c: any) => String(c?.milkCategory || '').toUpperCase() === activeCategory
        )
      : []
    : []
  const categoryChartSelection = hasRateChartsMap
    ? selectActiveRateChartForCategory(chartCandidates, {
        milkCategory: activeCategory,
        centerId: measurementConfig.centerId || rateCharts?.[activeCategory]?.centerId || undefined,
        referenceDate: serverTimeContext?.businessDate,
      })
    : null
  const activeCategoryChart = categoryChartSelection?.chart || null

  const fatMinBound = measurementConfig.fatMin ?? 0.1
  const fatMaxBound =
    measurementConfig.fatMax ?? (activeCategory === 'BUFFALO' ? 15.0 : 8.0)
  const snfMinBound =
    measurementConfig.snfMin ?? (activeCategory === 'BUFFALO' ? 7.5 : 7.0)
  const snfMaxBound =
    measurementConfig.snfMax ?? (activeCategory === 'BUFFALO' ? 12.5 : 11.0)
  const degreeMinBound = measurementConfig.degreeMin ?? 15.0
  const degreeMaxBound = measurementConfig.degreeMax ?? 45.0

  const [isManualOverride, setIsManualOverride] = useState(
    !measurements.scaleConnected && !measurements.analyzerConnected
  )
  const userToggledAutoDeriveRef = useRef(false)
  const [autoDeriveSnfFromClr, setAutoDeriveSnfFromClr] = useState(() =>
    Boolean(measurementConfig.snfEnabled && measurementConfig.degreeEnabled)
  )

  useEffect(() => {
    if (!measurementConfig.snfEnabled) {
      userToggledAutoDeriveRef.current = false
      setAutoDeriveSnfFromClr(false)
      return
    }
    if (!userToggledAutoDeriveRef.current) {
      setAutoDeriveSnfFromClr(Boolean(measurementConfig.snfEnabled && measurementConfig.degreeEnabled))
    }
  }, [measurementConfig.versionNumber, measurementConfig.snfEnabled, measurementConfig.degreeEnabled])

  const reqs = hasRateChartsMap
    ? resolveCategoryMeasurementRequirements({
        config: measurementConfig,
        chart: activeCategoryChart,
        milkCategory: activeCategory,
        referenceDate: serverTimeContext?.businessDate,
        autoDeriveSnfFromClr,
      })
    : null

  const axesMode = reqs?.chartAxesMode || null
  const snfEnabled = Boolean(measurementConfig.snfEnabled)
  const degreeEnabled = Boolean(measurementConfig.degreeEnabled)
  const showSnfCard = snfEnabled
  const showDegreeCard =
    degreeEnabled ||
    Boolean(snfEnabled && autoDeriveSnfFromClr)

  const isSnfMandatory = reqs
    ? reqs.snfRequired
    : Boolean(snfEnabled && measurementConfig.snfRequired)
  const isDegreeMandatory = reqs
    ? reqs.degreeRequired
    : Boolean(degreeEnabled && measurementConfig.degreeRequired)
  const snfUsedForRate = reqs ? reqs.snfUsedForRate : false
  const degreeUsedForRate = reqs ? reqs.degreeUsedForRate : false

  const visibleCardCount =
    1 +
    (measurementConfig.fatEnabled !== false ? 1 : 0) +
    (showSnfCard ? 1 : 0) +
    (showDegreeCard ? 1 : 0)
  const gridColsClass =
    visibleCardCount <= 2
      ? 'grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 items-stretch'
      : visibleCardCount === 3
      ? 'grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3.5 items-stretch'
      : 'grid-cols-2 min-[1200px]:grid-cols-4 gap-2.5 sm:gap-3 items-stretch'

  const manualAllowed =
    isManualOverride || !measurements.scaleConnected || !measurements.analyzerConnected

  const handleWeightChange = (val: number | null) => {
    const cleanVal = val ?? 0
    updateMeasurements(
      {
        weightLiters: cleanVal,
        scaleStable: cleanVal > 0,
      },
      {
        weightSource: 'MANUAL',
        manualOverride: measurements.scaleConnected ? true : measurementProvenance.manualOverride,
      }
    )
  }

  const handleFatChange = (val: number | null) => {
    const fatVal = val ?? 0
    if (
      snfEnabled &&
      autoDeriveSnfFromClr &&
      measurements.clrDensity !== null &&
      measurements.clrDensity >= snfFormula.minValidClr &&
      measurements.clrDensity <= snfFormula.maxValidClr &&
      fatVal > 0
    ) {
      const derived = deriveSnfFromClrAndFat({
        clr: measurements.clrDensity,
        fat: fatVal,
        temperatureC: measurements.temperatureCelsius,
        config: snfFormula,
      })
      if (derived && Number.isFinite(derived.snfPercentage)) {
        updateMeasurements(
          { fat: fatVal, snf: derived.snfPercentage },
          {
            fatSource: 'MANUAL',
            snfSource: 'DERIVED',
            snfFormulaVersion: derived.formulaVersion,
            snfFormulaExpression: derived.formulaExpression,
          }
        )
        return
      }
    }
    updateMeasurements(
      { fat: fatVal },
      {
        fatSource: 'MANUAL',
        manualOverride: measurements.analyzerConnected ? true : measurementProvenance.manualOverride,
      }
    )
  }

  const handleSnfChange = (val: number | null) => {
    if (!snfEnabled) return
    const snfVal = val ?? 0
    updateMeasurements(
      { snf: snfVal },
      {
        snfSource: 'MANUAL',
        manualOverride: measurements.analyzerConnected ? true : measurementProvenance.manualOverride,
      }
    )
  }

  const handleClrChange = (val: number | null) => {
    if (!showDegreeCard) return
    if (val === null) {
      updateMeasurements({ clrDensity: null }, { clrSource: 'MANUAL' })
      return
    }
    if (
      snfEnabled &&
      autoDeriveSnfFromClr &&
      val >= snfFormula.minValidClr &&
      val <= snfFormula.maxValidClr &&
      measurements.fat > 0
    ) {
      const derived = deriveSnfFromClrAndFat({
        clr: val,
        fat: measurements.fat,
        temperatureC: measurements.temperatureCelsius,
        config: snfFormula,
      })
      if (derived && Number.isFinite(derived.snfPercentage)) {
        updateMeasurements(
          { clrDensity: val, snf: derived.snfPercentage },
          {
            clrSource: 'MANUAL',
            snfSource: 'DERIVED',
            snfFormulaVersion: derived.formulaVersion,
            snfFormulaExpression: derived.formulaExpression,
          }
        )
        return
      }
    }
    updateMeasurements({ clrDensity: val }, { clrSource: 'MANUAL' })
  }

  const handleDeriveSnfNow = () => {
    if (!snfEnabled || measurements.clrDensity === null || measurements.fat <= 0) return
    const derived = deriveSnfFromClrAndFat({
      clr: measurements.clrDensity,
      fat: measurements.fat,
      temperatureC: measurements.temperatureCelsius,
      config: snfFormula,
    })
    if (derived && Number.isFinite(derived.snfPercentage)) {
      updateMeasurements(
        { snf: derived.snfPercentage },
        {
          snfSource: 'DERIVED',
          snfFormulaVersion: derived.formulaVersion,
          snfFormulaExpression: derived.formulaExpression,
        }
      )
    }
  }

  const handleDeriveClrNow = () => {
    if (!snfEnabled || measurements.snf <= 0 || measurements.fat <= 0) return
    const derivedClr = deriveClrFromSnfAndFat({
      snf: measurements.snf,
      fat: measurements.fat,
      config: snfFormula,
    })
    if (Number.isFinite(derivedClr)) {
      updateMeasurements(
        { clrDensity: derivedClr },
        {
          clrSource: 'DERIVED',
          snfFormulaVersion: snfFormula.versionNumber,
        }
      )
    }
  }

  return (
    <ClayCard className="p-3.5 sm:p-4 lg:p-5 bg-dfarm-surface space-y-3.5">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-dfarm-peach/70 flex items-center justify-center text-dfarm-orange shrink-0">
            <ClipboardList className="w-4 h-4" />
          </div>
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <h2 className="text-sm sm:text-[15px] font-bold text-dfarm-text tracking-tight">
              Milk Intake Reading
            </h2>
            <span
              title={`Category Chart: ${activeCategoryChart ? `${activeCategory} v${activeCategoryChart.versionNumber || activeCategoryChart.version || 1} (${axesMode || 'UNCONFIGURED'})` : 'None Active'} • Capture Policy v${measurementConfig.versionNumber || 1} (Fat${snfEnabled ? '+SNF' : ''}${degreeEnabled ? '+CLR' : ''}) • Scope: ${activeCategoryChart?.centerScope || (measurementConfig.centerId ? 'Center' : 'Org-Wide')}${rateSyncStatus?.lastSyncedAt ? ` • Synced: ${rateSyncStatus.lastSyncedAt}` : ''}`}
              className="text-[10px] font-mono font-bold bg-dfarm-surface-alt text-dfarm-text-secondary px-2 py-0.5 rounded-full border border-dfarm-border"
            >
              {activeCategoryChart
                ? `${activeCategory} • ${axesMode || 'UNCONFIGURED'} • Chart v${activeCategoryChart.versionNumber || activeCategoryChart.version || 1} (${activeCategoryChart.centerId ? 'Center' : 'Org'})`
                : hasRateChartsMap
                ? `${activeCategory} • NO ACTIVE CHART`
                : `Capture v${measurementConfig.versionNumber || 1} (${measurementConfig.centerId ? 'Center' : 'Org'})`}
            </span>
            {activeAttempt && (
              <span className="text-[10px] font-mono font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full border border-amber-300">
                {collectionWorkflowState.replace(/_/g, ' ')}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {snfEnabled && (
            <label className="min-h-[36px] flex items-center gap-1.5 text-[11px] sm:text-xs bg-dfarm-surface-alt px-2.5 py-1 rounded-xl border border-dfarm-border cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoDeriveSnfFromClr}
                onChange={(e) => {
                  userToggledAutoDeriveRef.current = true
                  setAutoDeriveSnfFromClr(e.target.checked)
                }}
                className="rounded accent-[#FF6A00]"
              />
              <span className="font-semibold text-dfarm-text-secondary">Auto-Derive SNF from CLR</span>
            </label>
          )}

          <ClayButton
            variant="secondary"
            size="sm"
            onClick={tareScale}
            title="Zero scale reading"
            className="min-h-[36px] text-[11px] sm:text-xs px-2.5"
          >
            <RefreshCw className="w-3 h-3 mr-1" />
            Tare (0.00 L)
          </ClayButton>

          <button
            type="button"
            onClick={() => setIsManualOverride(!isManualOverride)}
            className={`min-h-[36px] px-2.5 py-1 rounded-xl text-[11px] sm:text-xs font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              manualAllowed
                ? 'bg-dfarm-peach/70 text-dfarm-orange-hover border-dfarm-orange/30'
                : 'bg-dfarm-surface-alt text-dfarm-text-muted border-dfarm-border hover:text-dfarm-text'
            }`}
          >
            <Edit3 className="w-3 h-3" />
            <span>{manualAllowed ? 'Manual Input Ready' : 'Enable Manual Override'}</span>
          </button>
        </div>
      </div>

      {/* EKOMILK KAM98-2A ESP32 BLE GATT Integration Bar */}
      {(() => {
        if (!esp32GatewayState) return null
        const bleConnected = esp32GatewayState.status === 'CONNECTED'
        const displayFrame =
          esp32GatewayState.latestFrame || esp32GatewayState.diagnosticPreview?.frame || null
        const isTrustedFrame =
          Boolean(esp32GatewayState.latestFrame) &&
          esp32GatewayState.trustStatus === 'VERIFIED_REGISTERED'
        const suitability = displayFrame
          ? evaluateEkomilkMilkCollectionSuitability(displayFrame)
          : null
        const isFreshFrame = Boolean(
          displayFrame && Date.now() - displayFrame.receivedAtMs <= 60_000
        )
        const isLiveAutoApplied = Boolean(
          isTrustedFrame && isFreshFrame && suitability?.suitableForCollection
        )
        const bleBadgeClass = bleConnected
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : esp32GatewayState.status === 'REVOKED' || esp32GatewayState.status === 'ERROR'
            ? 'bg-rose-50 text-rose-700 border-rose-200'
            : 'bg-amber-50 text-amber-800 border-amber-200'

        const handleBleConnectClick = async () => {
          await connectEsp32Analyzer()
        }

        return (
          <div className="rounded-2xl border border-dfarm-border bg-dfarm-surface-alt/70 p-3 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-dfarm-text">
                  <Bluetooth className="w-3.5 h-3.5 text-dfarm-orange shrink-0" />
                  <span>EKOMILK KAM98-2A (ESP32 BLE)</span>
                </div>
                <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${bleBadgeClass}`}>
                  {esp32GatewayState.status}
                </span>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border border-dfarm-border bg-white text-dfarm-text-secondary">
                  {esp32GatewayState.trustStatus}
                </span>
                {esp32GatewayState.deviceName && (
                  <span className="text-[11px] font-mono text-dfarm-text-secondary truncate max-w-[180px]">
                    {esp32GatewayState.deviceName}
                  </span>
                )}
                {esp32GatewayState.firmwareVersion && (
                  <span className="text-[10px] font-mono text-dfarm-text-muted">
                    FW {esp32GatewayState.firmwareVersion}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {['UNREGISTERED_DEVICE', 'CENTER_MISMATCH', 'ORGANIZATION_MISMATCH', 'UNVERIFIED'].includes(
                  esp32GatewayState.trustStatus
                ) && (
                  <ClayButton
                    variant="outline"
                    size="sm"
                    onClick={() => void refreshEsp32TrustRegistry()}
                    className="min-h-[34px] text-[11px] px-2.5"
                  >
                    <RefreshCw className="w-3 h-3 mr-1" />
                    Check Registry
                  </ClayButton>
                )}
                {bleConnected ? (
                  <ClayButton
                    variant="secondary"
                    size="sm"
                    onClick={() => void disconnectEsp32Analyzer()}
                    className="min-h-[34px] text-[11px] px-2.5"
                  >
                    <BluetoothOff className="w-3 h-3 mr-1" />
                    Disconnect BLE
                  </ClayButton>
                ) : (
                  <ClayButton
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleBleConnectClick()}
                    disabled={!esp32GatewayState.isSupported || !esp32GatewayState.isSecureContext}
                    className="min-h-[34px] text-[11px] px-2.5"
                  >
                    <Bluetooth className="w-3 h-3 mr-1" />
                    {esp32GatewayState.status === 'CONNECTING'
                      ? 'Selecting BLE...'
                      : 'Connect ESP32 / Milk Analyzer'}
                  </ClayButton>
                )}
              </div>
            </div>

            {esp32GatewayState.unsupportedReason && (
              <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5 flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>{esp32GatewayState.unsupportedReason}</span>
              </div>
            )}

            {esp32GatewayState.trustStatus === 'UNREGISTERED_DEVICE' && (
              <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-300 rounded-xl px-2.5 py-1.5 flex items-start gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  Read-only diagnostic preview: ESP32 bridge{' '}
                  <strong className="font-mono">
                    {esp32GatewayState.diagnosticPreview?.bridgeDeviceId ||
                      esp32GatewayState.bridgeDeviceId ||
                      'unknown'}
                  </strong>{' '}
                  is not registered for this dairy center. Register it via{' '}
                  <code className="font-mono">POST /api/v1/devices/register</code> before applying readings.
                </span>
              </div>
            )}

            {esp32GatewayState.lastError &&
              esp32GatewayState.trustStatus !== 'UNREGISTERED_DEVICE' && (
                <div className="text-[11px] text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-1.5 flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                  <span>{esp32GatewayState.lastError}</span>
                </div>
              )}

            {(bleConnected ||
              esp32GatewayState.bridgeDeviceId ||
              (esp32GatewayState.notificationEventCount ?? 0) > 0 ||
              (esp32GatewayState.receivedByteCount ?? 0) > 0 ||
              esp32GatewayState.rejectedPackets > 0 ||
              esp32GatewayState.lastRejectedFrameReason ||
              esp32GatewayState.lastRawFramePayload) && (() => {
              const appliedToMeasurements = Boolean(
                isLiveAutoApplied &&
                  displayFrame &&
                  displayFrame.channels.fat.value !== null &&
                  Math.abs(measurements.fat - displayFrame.channels.fat.value) < 0.01
              )
              const diagnosis = classifyEsp32PipelineStage(esp32GatewayState, {
                appliedToMeasurements,
              })
              const diagClass =
                diagnosis.severity === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : diagnosis.severity === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : diagnosis.severity === 'warning'
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-slate-50 border-slate-200 text-slate-800'

              return (
                <div className="space-y-2">
                  <div className="text-[10px] font-mono text-dfarm-text-secondary bg-white/80 border border-dfarm-border rounded-xl px-2.5 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>
                      Transport: <strong>ESP32 BLE Bridge (NUS)</strong>
                    </span>
                    <span>
                      Bridge: <strong>{esp32GatewayState.bridgeDeviceId || 'Waiting...'}</strong>
                    </span>
                    {typeof esp32GatewayState.notificationsSubscribed === 'boolean' && (
                      <span>
                        Notify:{' '}
                        <strong>{esp32GatewayState.notificationsSubscribed ? 'ON' : 'OFF'}</strong>
                      </span>
                    )}
                    <span>
                      Events: <strong>{esp32GatewayState.notificationEventCount ?? 0}</strong>
                    </span>
                    <span>
                      Bytes: <strong>{esp32GatewayState.receivedByteCount ?? 0}</strong>
                    </span>
                    <span>
                      HB: <strong>{esp32GatewayState.heartbeatCount ?? 0}</strong>
                    </span>
                    <span>
                      RAW Envelopes: <strong>{esp32GatewayState.rawSerialFrameCount ?? 0}</strong>
                    </span>
                    <span>
                      RX OK: <strong>{esp32GatewayState.acceptedPackets}</strong>
                    </span>
                    <span>
                      Frames: <strong>{esp32GatewayState.analyzerFramesReceived ?? 0}</strong>
                    </span>
                    <span>
                      Rej: <strong>{esp32GatewayState.rejectedPackets}</strong>
                    </span>
                    <span>
                      Bad JSON: <strong>{esp32GatewayState.invalidJsonCount ?? 0}</strong>
                    </span>
                    <span>
                      CRC Err: <strong>{esp32GatewayState.crcFailureCount}</strong>
                    </span>
                    {typeof esp32GatewayState.lastSequence === 'number' &&
                      esp32GatewayState.lastSequence >= 0 && (
                        <span>
                          Seq: <strong>{esp32GatewayState.lastSequence}</strong>
                        </span>
                      )}
                    {esp32GatewayState.lastReceivedAtMs && (
                      <span>
                        Last RX:{' '}
                        <strong>
                          {new Date(esp32GatewayState.lastReceivedAtMs).toLocaleTimeString()}
                        </strong>
                      </span>
                    )}
                    {esp32GatewayState.lastHeartbeatAtMs && (
                      <span>
                        HB Time:{' '}
                        <strong>
                          {new Date(esp32GatewayState.lastHeartbeatAtMs).toLocaleTimeString()}
                        </strong>
                      </span>
                    )}
                    {esp32GatewayState.lastAnalyzerFrameAtMs && (
                      <span>
                        Last Frame:{' '}
                        <strong>
                          {new Date(esp32GatewayState.lastAnalyzerFrameAtMs).toLocaleTimeString()}
                        </strong>
                      </span>
                    )}
                    {esp32GatewayState.lastRawFrameStatus && (
                      <span>
                        Last: <strong>{esp32GatewayState.lastRawFrameStatus}</strong>
                      </span>
                    )}
                    {esp32GatewayState.lastRawFramePayload && (
                      <span className="w-full text-dfarm-text break-all">
                        Exact Raw Payload:{' '}
                        <strong className="select-all">
                          {esp32GatewayState.lastRawFramePayload}
                        </strong>
                      </span>
                    )}
                    {esp32GatewayState.lastEnvelopeJson && (
                      <details className="w-full pt-0.5">
                        <summary className="cursor-pointer font-bold text-dfarm-text-secondary select-none">
                          Last Envelope ({esp32GatewayState.lastEnvelopeMsgType || 'UNKNOWN'} • CRC{' '}
                          {esp32GatewayState.lastEnvelopeCrcValid === true
                            ? 'OK'
                            : esp32GatewayState.lastEnvelopeCrcValid === false
                              ? 'FAIL'
                              : 'N/A'}
                          )
                        </summary>
                        <pre className="mt-1 p-2 rounded-lg bg-dfarm-surface-alt border border-dfarm-border text-[10px] whitespace-pre-wrap break-all select-all">
                          {esp32GatewayState.lastEnvelopeJson}
                        </pre>
                      </details>
                    )}
                    {esp32GatewayState.lastRejectedFrameReason && (
                      <span className="text-rose-700 w-full">
                        Frame Rejected: {esp32GatewayState.lastRejectedFrameReason}
                      </span>
                    )}
                  </div>

                  {esp32GatewayState.lastDecoderStatus === 'RAW_CAPTURE_UNDECODED' && (
                    <div className="text-[11px] text-rose-900 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-1.5 flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                      <span>
                        <strong>RAW_CAPTURE_UNDECODED:</strong> Exact payload preserved above, not decoded into FAT/SNF/CLR. No fabricated measurement values applied.
                      </span>
                    </div>
                  )}

                  {!(bleConnected && esp32GatewayState.trustStatus === 'VERIFIED_REGISTERED' && !displayFrame) && (
                    <div className={`text-[11px] border rounded-xl px-2.5 py-1.5 flex items-start gap-1.5 ${diagClass}`}>
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        <strong>{diagnosis.caseLabel}:</strong> {diagnosis.summary} {diagnosis.action}
                      </span>
                    </div>
                  )}
                </div>
              )
            })()}

            {bleConnected &&
              esp32GatewayState.trustStatus === 'VERIFIED_REGISTERED' &&
              !displayFrame && (
                <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5 flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Bluetooth is connected (RX OK includes BLE heartbeats/diagnostics; 0 analyzer frames received yet). Waiting for EKOMILK RS232 data. Check DB9 cable pins 2/3/5, MAX3232 power (3V3 &amp; GND), and MAX3232 RXD → ESP32 GPIO16. If Serial Monitor shows <code className="font-mono">bytes=0</code>, verify or swap DB9 Pin 2 &amp; Pin 3.
                  </span>
                </div>
              )}

            {esp32GatewayState.trustStatus === 'REPLAY_SEQUENCE_REJECTED' && (
              <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5 flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  ESP32 sequence counter reset (common after reflashing or erasing flash). Refresh this browser page and reconnect BLE to accept the new sequence.
                </span>
              </div>
            )}

            {displayFrame && (
              <div className="rounded-xl border border-dfarm-border bg-white p-2.5 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border ${
                      isLiveAutoApplied
                        ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                        : 'text-amber-800 bg-amber-50 border-amber-200'
                    }`}
                  >
                    {isLiveAutoApplied
                      ? 'LIVE • AUTO-APPLIED'
                      : isTrustedFrame
                        ? 'DIAGNOSTIC ONLY'
                        : 'READ-ONLY PREVIEW • UNREGISTERED'}
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full border border-dfarm-border text-dfarm-text-secondary">
                    {displayFrame.isStable ? 'STABLE' : 'UNCONFIRMED'}
                  </span>
                  <span className="text-[10px] font-mono text-dfarm-text-muted">
                    {new Date(displayFrame.receivedAtMs).toLocaleTimeString()}
                  </span>
                  {esp32GatewayState.lastRawFrameStatus && (
                    <span className="text-[10px] font-mono text-dfarm-text-muted">
                      • {esp32GatewayState.lastRawFrameStatus}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-dfarm-text">
                  <span>
                    FAT <strong>{displayFrame.channels.fat.rawToken ?? 'N/A'}%</strong>
                  </span>
                  {snfEnabled && (
                    <span>
                      SNF <strong>{displayFrame.channels.snf.rawToken ?? 'N/A'}%</strong>
                    </span>
                  )}
                  {showDegreeCard && (
                    <span>
                      CLR <strong>{displayFrame.channels.clr.rawToken ?? 'N/A'}</strong>
                    </span>
                  )}
                  <span className="text-dfarm-text-secondary">
                    Water (RO) <strong>{displayFrame.channels.addedWater.rawToken ?? 'N/A'}%</strong>
                  </span>
                  <span className="text-dfarm-text-secondary">
                    Protein (RO) <strong>{displayFrame.channels.protein.rawToken ?? 'N/A'}%</strong>
                  </span>
                </div>

                {suitability && !suitability.suitableForCollection && (
                  <div className="text-[11px] text-amber-800">
                    Diagnostic only (not suitable for normal milk collection):{' '}
                    {suitability.reasons.join(' ')}
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })()}

      {/* Dynamic Responsive Grid: adapts cleanly for FAT_ONLY (2), FAT_SNF (3), or FAT_SNF_DEGREE (4) */}
      <div className={`grid ${gridColsClass}`}>
        {/* 1. Net Volume / Weight */}
        <ReadingCard
          orderNumber={1}
          label="Net Volume / Weight"
          value={measurements.weightLiters}
          unit="L"
          decimals={2}
          icon={Scale}
          source={measurementProvenance.weightSource}
          hardwareConnected={measurements.scaleConnected}
          status={
            measurements.weightLiters > 0 && measurements.scaleStable
              ? 'valid'
              : measurements.weightLiters <= 0
              ? 'warning'
              : 'error'
          }
            statusNote={
            measurements.scaleConnected
              ? measurements.scaleStable
                ? 'Scale Locked'
                : 'Stabilizing...'
              : measurements.weightLiters > 0
              ? 'Manual Entered'
              : 'Enter Quantity'
          }
          editable={isManualOverride || !measurements.scaleConnected}
          onChangeValue={handleWeightChange}
          step={0.1}
          min={0}
          max={500}
        />

        {/* 2. Milk Fat % */}
        <ReadingCard
          orderNumber={2}
          label="FAT"
          value={measurements.fat}
          unit="%"
          decimals={1}
          icon={Droplet}
          source={measurementProvenance.fatSource}
          hardwareConnected={measurements.analyzerConnected}
          status={
            measurements.fat === 0
              ? 'warning'
              : measurements.fat >= fatMinBound &&
                measurements.fat <= fatMaxBound
              ? 'valid'
              : 'error'
          }
          statusNote={
            measurements.fat === 0
              ? measurements.analyzerConnected
                ? 'Awaiting Analyzer'
                : 'Enter Fat %'
              : measurements.fat >= fatMinBound &&
                measurements.fat <= fatMaxBound
              ? 'Within Bounds'
              : 'Out of Bounds'
          }
          editable={isManualOverride || !measurements.analyzerConnected}
          onChangeValue={handleFatChange}
          step={0.1}
          min={0}
          max={16.0}
        />

        {/* 3. SNF % (rendered strictly when SNF capture is enabled) */}
        {showSnfCard && (
        <ReadingCard
          orderNumber={3}
          label="SNF"
          value={measurements.snf}
          unit="%"
          decimals={1}
          icon={Sparkles}
          source={measurementProvenance.snfSource}
          hardwareConnected={measurements.analyzerConnected}
          status={
            measurements.snf === 0
              ? (isSnfMandatory ? 'warning' : 'valid')
              : measurements.snf >= snfMinBound &&
                measurements.snf <= snfMaxBound
              ? 'valid'
              : 'error'
          }
          statusNote={
            measurementProvenance.snfSource === 'DERIVED'
              ? 'Derived from CLR'
              : measurements.snf === 0
              ? snfUsedForRate
                ? (autoDeriveSnfFromClr ? 'Enter or Derive (Required for Rate)' : 'Required for Rate')
                : measurementConfig.snfRequired
                ? 'Required (Global)'
                : 'Optional (Info Only)'
              : measurements.snf >= snfMinBound &&
                measurements.snf <= snfMaxBound
              ? (snfUsedForRate ? 'Within Bounds (Rate)' : measurementConfig.snfRequired ? 'Required (Global)' : 'Optional (Info Only)')
              : 'Out of Bounds'
          }
          editable={isManualOverride || !measurements.analyzerConnected}
          onChangeValue={handleSnfChange}
          step={0.1}
          min={5.0}
          max={14.0}
          footerAction={
            snfEnabled && autoDeriveSnfFromClr && measurements.clrDensity !== null && measurements.fat > 0 ? (
              <button
                type="button"
                onClick={handleDeriveSnfNow}
                className="text-xs font-bold text-dfarm-orange hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Calculator className="w-3.5 h-3.5" /> Derive
              </button>
            ) : undefined
          }
        />
        )}

        {/* 4. Degree (CLR) pricing/capture axis OR internal CLR helper for SNF derivation */}
        {showDegreeCard && (
        <ReadingCard
          orderNumber={showSnfCard ? 4 : 3}
          label={degreeEnabled ? 'Degree (CLR)' : 'CLR (SNF Helper)'}
          value={measurements.clrDensity}
          unit="CLR"
          decimals={1}
          icon={FlaskConical}
          source={measurementProvenance.clrSource || 'MANUAL'}
          hardwareConnected={measurements.analyzerConnected}
          status={
            measurements.clrDensity === null
              ? (isDegreeMandatory ? 'warning' : 'valid')
              : measurements.clrDensity >= degreeMinBound &&
                measurements.clrDensity <= degreeMaxBound
              ? 'valid'
              : 'error'
          }
          statusNote={
            !degreeEnabled
              ? measurements.clrDensity === null
                ? 'Enter CLR for SNF'
                : 'For SNF Calc Only'
              : measurements.clrDensity === null
              ? degreeUsedForRate
                ? 'Required for Rate'
                : measurementConfig.degreeRequired
                ? 'Required (Global)'
                : 'Optional (Info Only)'
              : measurementProvenance.clrSource === 'DERIVED'
              ? 'Derived from SNF'
              : degreeUsedForRate
              ? 'Lactometer (Rate)'
              : measurementConfig.degreeRequired
              ? 'Required (Global)'
              : 'Optional (Info Only)'
          }
          editable={isManualOverride || !measurements.analyzerConnected}
          onChangeValue={handleClrChange}
          step={0.5}
          min={15}
          max={45}
          allowEmpty={true}
          footerAction={
            snfEnabled && autoDeriveSnfFromClr && measurements.snf > 0 && measurements.fat > 0 ? (
              <button
                type="button"
                onClick={handleDeriveClrNow}
                className="text-xs font-bold text-indigo-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Calculator className="w-3.5 h-3.5" /> Calc CLR
              </button>
            ) : undefined
          }
        />
        )}
      </div>

      {(() => {
        const readableErrors = measurements.validationErrors.filter(
          (err) =>
            !/not connected|RATE_CHART_REQUIRES_DISABLED_MEASUREMENT|disabled in global/i.test(err)
        )
        const hasEnteredReading =
          measurements.weightLiters > 0 ||
          measurements.fat > 0 ||
          (snfEnabled && measurements.snf > 0) ||
          (showDegreeCard && measurements.clrDensity !== null && measurements.clrDensity > 0)
        const showConciseWarning =
          hasEnteredReading && !measurements.readingsValid && readableErrors.length > 0
        const showOverrideInput =
          (measurements.scaleConnected || measurements.analyzerConnected) &&
          measurementProvenance.manualOverride

        if (!showConciseWarning && !showOverrideInput) {
          return null
        }

        const displayAlertText = readableErrors[0]

        return (
          <div className="space-y-2">
            {showConciseWarning && (
              <div
                role="alert"
                className="px-3 py-2 rounded-xl border text-xs flex items-center gap-2 border-amber-200 bg-amber-50 text-amber-900"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
                <span className="font-medium leading-snug">{displayAlertText}</span>
              </div>
            )}

            {showOverrideInput && (
              <div className="flex items-center justify-end">
                <input
                  type="text"
                  value={measurementProvenance.overrideReason || ''}
                  onChange={(e) =>
                    setMeasurementProvenance((prev) => ({
                      ...prev,
                      manualOverride: true,
                      overrideReason: e.target.value,
                    }))
                  }
                  placeholder="Reason for overriding live reading..."
                  className="px-3 py-1.5 text-xs rounded-xl border border-amber-300 bg-white w-full sm:w-72 focus:outline-none focus:border-dfarm-orange"
                />
              </div>
            )}
          </div>
        )
      })()}
    </ClayCard>
  )
}
