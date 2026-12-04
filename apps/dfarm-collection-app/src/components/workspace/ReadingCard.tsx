import React, { useState, useEffect } from 'react'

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
  decimals?: number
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
  decimals,
  footerAction,
}) => {
  const resolvedDecimals =
    decimals !== undefined ? decimals : unit === 'L' || unit === 'Liters' ? 2 : 1

  const formatNumericValue = (num: number | null) => {
    if (num === null || !Number.isFinite(num)) return ''
    return num.toFixed(resolvedDecimals)
  }

  const [isFocused, setIsFocused] = useState(false)
  const [draftStr, setDraftStr] = useState<string>(formatNumericValue(value))

  useEffect(() => {
    if (!isFocused) {
      setDraftStr(formatNumericValue(value))
    }
  }, [value, isFocused, resolvedDecimals])

  const statusStyles = {
    valid: 'border-dfarm-border bg-dfarm-surface focus-within:border-dfarm-orange focus-within:ring-2 focus-within:ring-dfarm-orange/15',
    warning: 'border-amber-300 bg-amber-50/30 focus-within:border-dfarm-orange',
    error: 'border-rose-300 bg-rose-50/35 focus-within:border-rose-500',
  }

  const indicatorColors = {
    valid: 'bg-emerald-500',
    warning: 'bg-amber-500 animate-pulse',
    error: 'bg-rose-500',
  }

  const sourceBadge =
    source === 'MACHINE'
      ? { text: 'Machine', dot: 'bg-emerald-500', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
      : source === 'DERIVED'
      ? { text: 'Derived', dot: 'bg-indigo-500', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' }
      : { text: 'Manual', dot: 'bg-amber-500', cls: 'bg-amber-50 text-amber-800 border-amber-200' }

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
    <div
      className={`rounded-2xl border p-3 sm:p-4 shadow-[0_6px_18px_-6px_rgba(33,27,24,0.06)] flex flex-col justify-between gap-2 transition-all min-w-0 ${statusStyles[status]}`}
    >
      {/* Main Content: Warm Left Icon + Label + High-Contrast Numeric Value */}
      <div className="flex items-start gap-2.5 sm:gap-3.5 min-w-0">
        <div
          className="w-8 h-8 sm:w-11 sm:h-11 rounded-xl bg-dfarm-peach/70 border border-dfarm-orange/15 flex items-center justify-center text-dfarm-orange shrink-0 mt-0.5"
          title={orderNumber ? `Reading #${orderNumber}` : undefined}
        >
          <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
        </div>

        <div className="min-w-0 flex-1">
          <span className="text-[10px] sm:text-[11px] font-bold text-dfarm-text-muted uppercase tracking-wider leading-tight block">
            {label}
          </span>

          <div className="mt-1 flex items-baseline gap-1 sm:gap-1.5 min-w-0">
            {editable ? (
              <input
                type="number"
                inputMode="decimal"
                step={step}
                min={min}
                max={max}
                value={isFocused ? draftStr : formatNumericValue(value)}
                placeholder={allowEmpty ? '--.-' : '0.0'}
                onFocus={() => {
                  setIsFocused(true)
                  setDraftStr(value === null || Number.isNaN(value) ? '' : String(value))
                }}
                onBlur={() => {
                  setIsFocused(false)
                  setDraftStr(formatNumericValue(value))
                }}
                onChange={(e) => handleInputChange(e.target.value)}
                aria-label={label}
                className="reading-number-input w-full min-w-0 bg-transparent text-dfarm-text font-extrabold text-[22px] sm:text-3xl xl:text-[32px] leading-none tracking-tight tabular-nums focus:outline-none placeholder:text-dfarm-text-muted/50"
              />
            ) : (
              <span className="text-[22px] sm:text-3xl xl:text-[32px] font-extrabold text-dfarm-text leading-none tracking-tight tabular-nums truncate">
                {value !== null && Number.isFinite(value)
                  ? value.toFixed(resolvedDecimals)
                  : '--.-'}
              </span>
            )}
            <span className="text-sm sm:text-lg font-bold text-dfarm-text-muted shrink-0 leading-none">
              {unit}
            </span>
          </div>
        </div>
      </div>

      {/* Footer: Telemetry Status Note + Action + Source Pill (wraps cleanly without clipping on 360px) */}
      <div className="pt-1.5 border-t border-dfarm-border/70 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[10px] sm:text-[11px] text-dfarm-text-muted min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${indicatorColors[status]}`} />
          <span className="font-medium leading-tight">
            {statusNote || (hardwareConnected ? 'Web Serial Active' : 'Device Not Connected')}
          </span>
        </div>

        <div className="flex items-center gap-1.5 ml-auto shrink-0">
          {footerAction && <span>{footerAction}</span>}
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${sourceBadge.cls}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${sourceBadge.dot}`} />
            <span>{sourceBadge.text}</span>
          </span>
        </div>
      </div>
    </div>
  )
}
