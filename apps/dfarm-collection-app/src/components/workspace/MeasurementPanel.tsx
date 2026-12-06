import React, { useState } from 'react'
import { useHardware } from '@/context/HardwareContext'
import { ClayCard, ClayButton } from '@/components/ui'
import { ReadingCard } from './ReadingCard'
import {
  Activity,
  Scale,
  Droplet,
  Sparkles,
  AlertCircle,
  RefreshCw,
  Calculator,
  CheckCircle2,
  FlaskConical,
  ClipboardList,
  Edit3,
} from 'lucide-react'
import { deriveSnfFromClrAndFat, deriveClrFromSnfAndFat } from '@dfarm/shared-types'

export const MeasurementPanel: React.FC = () => {
  const {
    measurements,
    measurementProvenance,
    setMeasurementProvenance,
    updateMeasurements,
    tareScale,
    snfFormula,
    measurementConfig,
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
            {activeAttempt && (
              <span className="text-[10px] font-mono font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full border border-amber-300">
                {collectionWorkflowState.replace(/_/g, ' ')}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <label className="min-h-[36px] flex items-center gap-1.5 text-[11px] sm:text-xs bg-dfarm-surface-alt px-2.5 py-1 rounded-xl border border-dfarm-border cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoDeriveSnfFromClr}
              onChange={(e) => setAutoDeriveSnfFromClr(e.target.checked)}
              className="rounded accent-[#FF6A00]"
            />
            <span className="font-semibold text-dfarm-text-secondary">Auto-Derive SNF from CLR</span>
          </label>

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

      {/* 4-in-a-row Desktop (1200px+), 2-per-row Tablet & Mobile: 1. Net Volume / Weight, 2. FAT, 3. SNF, 4. CLR / Density */}
      <div className="grid grid-cols-2 min-[1200px]:grid-cols-4 gap-2.5 sm:gap-3.5 items-stretch">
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
              : measurements.fat >= (measurementConfig.fatMin ?? 2.0) &&
                measurements.fat <= (measurementConfig.fatMax ?? 15.0)
              ? 'valid'
              : 'error'
          }
          statusNote={
            measurements.fat === 0
              ? measurements.analyzerConnected
                ? 'Awaiting Analyzer'
                : 'Enter Fat %'
              : measurements.fat >= (measurementConfig.fatMin ?? 2.0) &&
                measurements.fat <= (measurementConfig.fatMax ?? 15.0)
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
        {measurementConfig.snfEnabled && (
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
              ? (measurementConfig.snfRequired ? 'warning' : 'valid')
              : measurements.snf >= (measurementConfig.snfMin ?? 6.0) &&
                measurements.snf <= (measurementConfig.snfMax ?? 12.0)
              ? 'valid'
              : 'error'
          }
          statusNote={
            measurementProvenance.snfSource === 'DERIVED'
              ? 'Derived from CLR'
              : measurements.snf === 0
              ? (measurementConfig.snfRequired ? 'Enter or Derive' : 'Optional')
              : measurements.snf >= (measurementConfig.snfMin ?? 6.0) &&
                measurements.snf <= (measurementConfig.snfMax ?? 12.0)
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
                className="text-xs font-bold text-dfarm-orange hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Calculator className="w-3.5 h-3.5" /> Derive
              </button>
            ) : undefined
          }
        />
        )}

        {/* 4. CLR / Density (rendered only if enabled in Dairy Measurement Config or SNF derivation) */}
        {(measurementConfig.degreeEnabled || (measurementConfig.snfEnabled && autoDeriveSnfFromClr)) && (
        <ReadingCard
          orderNumber={measurementConfig.snfEnabled ? 4 : 3}
          label="Degree (CLR)"
          value={measurements.clrDensity}
          unit="CLR"
          decimals={1}
          icon={FlaskConical}
          source={measurementProvenance.clrSource || 'MANUAL'}
          hardwareConnected={measurements.analyzerConnected}
          status={
            measurements.clrDensity === null
              ? (measurementConfig.degreeEnabled && measurementConfig.degreeRequired ? 'warning' : 'valid')
              : measurements.clrDensity >= (measurementConfig.degreeMin ?? 15.0) &&
                measurements.clrDensity <= (measurementConfig.degreeMax ?? 45.0)
              ? 'valid'
              : 'error'
          }
          statusNote={
            measurements.clrDensity === null
              ? (measurementConfig.degreeEnabled && measurementConfig.degreeRequired ? 'Required CLR' : 'Optional / Derive')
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
            measurementConfig.snfEnabled && measurements.snf > 0 && measurements.fat > 0 ? (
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

      {/* Single-Line Compact Validation Status + SNF Formula Bar */}
      <div
        className={`px-3 py-1.5 rounded-xl border text-[11px] flex flex-wrap items-center justify-between gap-x-3 gap-y-1 ${
          measurements.validationErrors.length === 0 && measurements.readingsValid
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
            : 'bg-amber-50/90 border-amber-200 text-amber-900'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {measurements.validationErrors.length === 0 && measurements.readingsValid ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="font-semibold">Readings captured successfully</span>
            </>
          ) : (
            <>
              <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="leading-snug">
                <strong className="font-bold">Intake Validation Advisory:</strong>{' '}
                {measurements.validationErrors.join(' • ')}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-dfarm-text-secondary">
          <span className="inline-flex items-center gap-1">
            <Activity className="w-3 h-3 text-dfarm-orange shrink-0" />
            <span className="font-bold text-dfarm-text">SNF Formula (v{snfFormula.versionNumber}):</span>
            <span className="font-mono">
              SNF = CLR/{snfFormula.clrDivisor} + {snfFormula.fatCoefficient}×FAT + {snfFormula.constantOffset}
            </span>
            {snfFormula.enableTempCorrection && (
              <span className="text-indigo-700">
                (Temp {snfFormula.referenceTempC}°C ± {snfFormula.tempCorrectionPerC}/°C)
              </span>
            )}
          </span>

          {(measurements.scaleConnected || measurements.analyzerConnected) &&
            measurementProvenance.manualOverride && (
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
                className="px-2 py-0.5 text-[11px] rounded-md border border-amber-300 bg-white w-full sm:w-56 focus:outline-none focus:border-dfarm-orange"
              />
            )}
        </div>
      </div>
    </ClayCard>
  )
}
