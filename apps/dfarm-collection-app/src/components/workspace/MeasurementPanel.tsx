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
} from 'lucide-react'
import { deriveSnfFromClrAndFat, deriveClrFromSnfAndFat, derivePricingAxesMode } from '@dfarm/shared-types'

export const MeasurementPanel: React.FC = () => {
  const {
    measurements,
    measurementProvenance,
    setMeasurementProvenance,
    updateMeasurements,
    tareScale,
    snfFormula,
    measurementConfig,
    rateSyncStatus,
    collectionWorkflowState,
    activeAttempt,
  } = useHardware()

  const axesMode = derivePricingAxesMode(measurementConfig)
  const snfEnabled = Boolean(measurementConfig.snfEnabled)
  const degreeEnabled = Boolean(measurementConfig.degreeEnabled)
  const isSnfMandatory = Boolean(snfEnabled && (measurementConfig.snfRequired || measurementConfig.snfUsedForRate))
  const isDegreeMandatory = Boolean(degreeEnabled && (measurementConfig.degreeRequired || measurementConfig.degreeUsedForRate))

  const fatMinBound =
    measurementConfig.fatMin ?? (measurements.milkCategory === 'BUFFALO' ? 4.5 : 2.5)
  const fatMaxBound =
    measurementConfig.fatMax ?? (measurements.milkCategory === 'BUFFALO' ? 15.0 : 8.0)
  const snfMinBound =
    measurementConfig.snfMin ?? (measurements.milkCategory === 'BUFFALO' ? 7.5 : 7.0)
  const snfMaxBound =
    measurementConfig.snfMax ?? (measurements.milkCategory === 'BUFFALO' ? 12.5 : 11.0)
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

  const showDegreeCard = degreeEnabled || (snfEnabled && autoDeriveSnfFromClr)
  const visibleCardCount =
    1 +
    (measurementConfig.fatEnabled !== false ? 1 : 0) +
    (snfEnabled ? 1 : 0) +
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
              title={`Config v${measurementConfig.versionNumber || 1} • Mode: ${axesMode} • Scope: ${measurementConfig.centerId ? 'Center' : 'Org-Wide'}${rateSyncStatus?.lastSyncedAt ? ` • Synced: ${rateSyncStatus.lastSyncedAt}` : ''}`}
              className="text-[10px] font-mono font-bold bg-dfarm-surface-alt text-dfarm-text-secondary px-2 py-0.5 rounded-full border border-dfarm-border"
            >
              {axesMode} • v{measurementConfig.versionNumber || 1} ({measurementConfig.centerId ? 'Center' : 'Org'})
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
          min={1.0}
          max={16.0}
        />

        {/* 3. SNF % (rendered only if enabled in Dairy Measurement Config) */}
        {snfEnabled && (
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
              ? measurementConfig.snfUsedForRate
                ? (autoDeriveSnfFromClr ? 'Enter or Derive (Rate)' : 'Required for Rate')
                : measurementConfig.snfRequired
                ? 'Required SNF'
                : 'Optional'
              : measurements.snf >= snfMinBound &&
                measurements.snf <= snfMaxBound
              ? 'Within Bounds'
              : 'Out of Bounds'
          }
          editable={isManualOverride || !measurements.analyzerConnected}
          onChangeValue={handleSnfChange}
          step={0.1}
          min={5.0}
          max={14.0}
          footerAction={
            autoDeriveSnfFromClr && measurements.clrDensity !== null && measurements.fat > 0 ? (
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

        {/* 4. Degree (CLR) pricing axis OR internal CLR (SNF Helper) when Auto-Derive SNF is toggled ON */}
        {showDegreeCard && (
        <ReadingCard
          orderNumber={snfEnabled ? 4 : 3}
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
              ? measurementConfig.degreeUsedForRate
                ? 'Required for Rate'
                : measurementConfig.degreeRequired
                ? 'Required CLR'
                : 'Optional'
              : measurementProvenance.clrSource === 'DERIVED'
              ? 'Derived from SNF'
              : 'Lactometer'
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
          (err) => !/not connected/i.test(err)
        )
        const hasEnteredReading =
          measurements.weightLiters > 0 ||
          measurements.fat > 0 ||
          measurements.snf > 0 ||
          (measurements.clrDensity !== null && measurements.clrDensity > 0)
        const showConciseWarning = hasEnteredReading && !measurements.readingsValid && readableErrors.length > 0
        const showOverrideInput =
          (measurements.scaleConnected || measurements.analyzerConnected) &&
          measurementProvenance.manualOverride

        if (!showConciseWarning && !showOverrideInput) {
          return null
        }

        return (
          <div className="space-y-2">
            {showConciseWarning && (
              <div
                role="alert"
                className="px-3 py-2 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="font-medium leading-snug">{readableErrors[0]}</span>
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
