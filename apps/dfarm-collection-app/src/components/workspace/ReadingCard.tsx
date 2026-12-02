import React, { useState, useEffect } from 'react'
import { ClayCard } from '@/components/ui'

interface ReadingCardProps {
  orderNumber?: number
  label: string
  value: number | null
  unit: string
  icon: React.ElementType
  status?: 'valid' | 'warning' | 'error'
  statusNote?: string
  source?: 'MACHINE' | 'MANUAL' | 'DERIVED'
  hardwareConnected?: boolean
  onChangeValue?: (val: number | null) => void
  editable?: boolean
  step?: number
  min?: number
  max?: number
  allowEmpty?: boolean
  footerAction?: React.ReactNode
}

export const ReadingCard: React.FC<ReadingCardProps> = ({
  orderNumber,
  label,
  value,
  unit,
  icon: Icon,
  status = 'valid',
  statusNote,
  source = 'MANUAL',
  hardwareConnected = false,
  onChangeValue,
  editable = false,
  step = 0.1,
  min = 0,
  max = 100,
  allowEmpty = false,
  footerAction,
}) => {
  const [draftStr, setDraftStr] = useState<string>(value === null ? '' : String(value))

  useEffect(() => {
    setDraftStr(value === null || Number.isNaN(value) ? '' : String(value))
  }, [value])

  const statusColors = {
    valid: 'text-text-primary border-border-subtle focus-within:border-primary-orange',
    warning: 'text-amber-700 border-amber-300 bg-amber-50/40',
    error: 'text-rose-700 border-rose-300 bg-rose-50/40',
  }

  const indicatorColors = {
    valid: 'bg-emerald-500',
    warning: 'bg-amber-500 animate-pulse',
    error: 'bg-rose-500',
  }

  const sourceBadge =
    source === 'MACHINE'
      ? { text: 'MACHINE', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' }
      : source === 'DERIVED'
      ? { text: 'DERIVED', cls: 'bg-indigo-100 text-indigo-800 border-indigo-300' }
      : { text: 'MANUAL', cls: 'bg-amber-100 text-amber-800 border-amber-300' }

  const handleInputChange = (raw: string) => {
    setDraftStr(raw)
    if (!onChangeValue) return
    if (raw.trim() === '') {
      onChangeValue(allowEmpty ? null : 0)
      return
    }
    const parsed = parseFloat(raw)
    if (Number.isFinite(parsed)) {
      onChangeValue(parsed)
    }
  }

  return (
    <ClayCard className={`p-4 flex flex-col justify-between border ${statusColors[status]} transition-all`}>
      {/* Top Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center space-x-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-peach/70 flex items-center justify-center text-primary-orange flex-shrink-0 font-bold text-xs">
            {orderNumber ? orderNumber : <Icon className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <span className="text-xs font-extrabold text-text-secondary uppercase tracking-wider block truncate">
              {label}
            </span>
          </div>
        </div>
        <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${sourceBadge.cls}`}>
          {sourceBadge.text}
        </span>
      </div>

      {/* Large High-Contrast Digital Inset LCD / Touch Input */}
      <div className="my-2.5 py-2.5 px-3 bg-stone-900 rounded-xl border border-stone-800 shadow-inner flex items-baseline justify-between">
        {editable ? (
          <input
            type="number"
            inputMode="decimal"
            step={step}
            min={min}
            max={max}
            value={draftStr}
            placeholder={allowEmpty ? '--.-' : '0.0'}
            onChange={(e) => handleInputChange(e.target.value)}
            aria-label={label}
            className="w-full bg-transparent text-emerald-400 font-mono font-bold text-2xl sm:text-3xl tracking-wider focus:outline-none placeholder:text-stone-600"
          />
        ) : (
          <span className="text-2xl sm:text-3xl font-mono font-bold text-emerald-400 tracking-wider">
            {value !== null && Number.isFinite(value)
              ? value.toFixed(step >= 0.5 && unit === 'Liters' ? 2 : 1)
              : '--.-'}
          </span>
        )}
        <span className="text-xs font-mono font-semibold text-stone-400 ml-2 flex-shrink-0">{unit}</span>
      </div>

      {/* Honest Telemetry & Validation Footer */}
      <div className="text-[10px] text-text-muted flex justify-between items-center gap-1.5">
        <div className="flex items-center space-x-1.5 min-w-0">
          <span className={`w-2 h-2 rounded-full flex-shrink-0 ${indicatorColors[status]}`} />
          <span className="truncate font-medium">
            {statusNote || (hardwareConnected ? 'Web Serial Active' : 'Device Not Connected')}
          </span>
        </div>
        {footerAction ? (
          footerAction
        ) : (
          <span className="font-mono text-[9px] text-text-secondary flex-shrink-0">
            {hardwareConnected ? 'SER-OK' : 'OFFLINE/MAN'}
          </span>
        )}
      </div>
    </ClayCard>
  )
}
