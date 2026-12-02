import React, { useState } from 'react'
import { useHardware } from '@/context/HardwareContext'
import { ClayCard, ClayButton } from '@/components/ui'
import { ReadingCard } from './ReadingCard'
import { Activity, Scale, Droplet, Sparkles, AlertCircle, RefreshCw, Calculator } from 'lucide-react'
import { deriveSnfFromClrAndFat, deriveClrFromSnfAndFat } from '@dfarm/shared-types'

export const MeasurementPanel: React.FC = () => {
  const {
    measurements,
    measurementProvenance,
    setMeasurementProvenance,
    updateMeasurements,
    tareScale,
    snfFormula,
    collectionWorkflowState,
    activeAttempt,
  } = useHardware()

  const [isManualOverride, setIsManualOverride] = useState(
    !measurements.scaleConnected && !measurements.analyzerConnected
  )
  const [autoDeriveSnfFromClr, setAutoDeriveSnfFromClr] = useState(true)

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
    if (val === null) {
      updateMeasurements({ clrDensity: null }, { clrSource: 'MANUAL' })
      return
    }
    if (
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
    if (measurements.clrDensity === null || measurements.fat <= 0) return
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
    if (measurements.snf <= 0 || measurements.fat <= 0) return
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
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center space-x-2">
          <Activity className="w-4 h-4 text-primary-orange" />
          <h2 className="text-sm font-bold text-text-primary uppercase tracking-wide">
            Milk Intake Weight & Quality Readings
          </h2>
          {activeAttempt && (
            <span className="text-[10px] font-mono bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full border border-amber-300">
              {collectionWorkflowState.replace(/_/g, ' ')}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center space-x-1.5 text-xs bg-cream px-2.5 py-1.5 rounded-xl border border-border-subtle cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoDeriveSnfFromClr}
              onChange={(e) => setAutoDeriveSnfFromClr(e.target.checked)}
              className="rounded text-primary-orange"
            />
            <span className="font-semibold text-text-secondary">Auto-Derive SNF from CLR</span>
          </label>

          <ClayButton
            variant="secondary"
            size="sm"
            onClick={tareScale}
            title="Zero scale reading"
            className="text-xs"
          >
            <RefreshCw className="w-3 h-3 mr-1" />
            Tare (0.00 L)
          </ClayButton>

          <ClayButton
            variant={manualAllowed ? 'primary' : 'ghost'}
            size="sm"
            onClick={() => setIsManualOverride(!isManualOverride)}
            className="text-xs"
          >
            {manualAllowed ? 'Manual Input Ready' : 'Enable Manual Override'}
          </ClayButton>
        </div>
      </div>

      {/* Exact Operator Priority Order: 1. Net Volume, 2. Fat %, 3. SNF %, 4. CLR / Density */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 1. Net Volume (Quantity / Weight) */}
        <ReadingCard
          orderNumber={1}
          label="1. Net Volume"
          value={measurements.weightLiters}
          unit="Liters"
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
              : 'Scale Not Connected'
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
          label="2. Fat %"
          value={measurements.fat}
          unit="%"
          icon={Droplet}
          source={measurementProvenance.fatSource}
          hardwareConnected={measurements.analyzerConnected}
          status={
            measurements.fat === 0
              ? 'warning'
              : measurements.fat >= 2.0 && measurements.fat <= 15.0
              ? 'valid'
              : 'error'
          }
          statusNote={
            measurements.fat === 0
              ? measurements.analyzerConnected
                ? 'Awaiting Analyzer'
                : 'Enter Fat %'
              : measurements.fat >= 2.0 && measurements.fat <= 15.0
              ? 'Within Bounds'
              : 'Out of Bounds'
          }
          editable={isManualOverride || !measurements.analyzerConnected}
          onChangeValue={handleFatChange}
          step={0.1}
          min={1.0}
          max={16.0}
        />

        {/* 3. SNF % */}
        <ReadingCard
          orderNumber={3}
          label="3. SNF %"
          value={measurements.snf}
          unit="%"
          icon={Sparkles}
          source={measurementProvenance.snfSource}
          hardwareConnected={measurements.analyzerConnected}
          status={
            measurements.snf === 0
              ? 'warning'
              : measurements.snf >= 6.0 && measurements.snf <= 12.0
              ? 'valid'
              : 'error'
          }
          statusNote={
            measurementProvenance.snfSource === 'DERIVED'
              ? 'Derived from CLR'
              : measurements.snf === 0
              ? 'Enter or Derive'
              : measurements.snf >= 6.0 && measurements.snf <= 12.0
              ? 'Within Bounds'
              : 'Out of Bounds'
          }
          editable={isManualOverride || !measurements.analyzerConnected}
          onChangeValue={handleSnfChange}
          step={0.1}
          min={5.0}
          max={14.0}
          footerAction={
            measurements.clrDensity !== null && measurements.fat > 0 ? (
              <button
                type="button"
                onClick={handleDeriveSnfNow}
                className="text-[9px] font-bold text-primary-orange hover:underline flex items-center"
              >
                <Calculator className="w-2.5 h-2.5 mr-0.5" /> Derive
              </button>
            ) : undefined
          }
        />

        {/* 4. CLR / Density */}
        <ReadingCard
          orderNumber={4}
          label="4. CLR / Density"
          value={measurements.clrDensity}
          unit="CLR"
          icon={Activity}
          source={measurementProvenance.clrSource || 'MANUAL'}
          hardwareConnected={measurements.analyzerConnected}
          status={
            measurements.clrDensity === null
              ? 'valid'
              : measurements.clrDensity >= snfFormula.minValidClr &&
                measurements.clrDensity <= snfFormula.maxValidClr
              ? 'valid'
              : 'error'
          }
          statusNote={
            measurements.clrDensity === null
              ? 'Optional / Derive'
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
            measurements.snf > 0 && measurements.fat > 0 ? (
              <button
                type="button"
                onClick={handleDeriveClrNow}
                className="text-[9px] font-bold text-indigo-700 hover:underline flex items-center"
              >
                <Calculator className="w-2.5 h-2.5 mr-0.5" /> Calc CLR
              </button>
            ) : undefined
          }
        />
      </div>

      {/* Configured SNF Formula & Manual Override Note Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-cream border border-border-subtle text-[11px] text-text-secondary">
        <div>
          <span className="font-bold text-text-primary">SNF Formula (v{snfFormula.versionNumber}): </span>
          <span className="font-mono">
            SNF = CLR/{snfFormula.clrDivisor} + {snfFormula.fatCoefficient}×FAT + {snfFormula.constantOffset}
          </span>
          {snfFormula.enableTempCorrection && (
            <span className="ml-2 text-indigo-700">
              (Temp Ref {snfFormula.referenceTempC}°C ± {snfFormula.tempCorrectionPerC}/°C)
            </span>
          )}
        </div>
        {(measurements.scaleConnected || measurements.analyzerConnected) && measurementProvenance.manualOverride && (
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
            placeholder="Reason for overriding live hardware reading..."
            className="px-2 py-1 text-xs rounded-lg border border-amber-300 bg-white w-64"
          />
        )}
      </div>

      {/* Validation Feedback Banner */}
      {measurements.validationErrors.length > 0 && (
        <ClayCard className="p-3 bg-amber-50/80 border border-amber-200 text-amber-800 text-xs flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0" />
          <div className="flex-1">
            <span className="font-semibold">Intake Validation Advisory: </span>
            <span>{measurements.validationErrors.join(' • ')}</span>
          </div>
        </ClayCard>
      )}
    </div>
  )
}
