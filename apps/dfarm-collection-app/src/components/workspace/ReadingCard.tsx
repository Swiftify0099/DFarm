import React, { useState, useRef } from 'react'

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
  const inputRef = useRef<HTMLInputElement | null>(null)

  const resolvedDecimals =
    decimals !== undefined ? decimals : unit === 'L' || unit === 'Liters' ? 2 : 1

  const formatNumericValue = (num: number | null) => {
    if (num === null || !Number.isFinite(num)) return ''
    return num.toFixed(resolvedDecimals)
  }

  const [isFocused, setIsFocused] = useState(false)
  const [draftStr, setDraftStr] = useState<string>(() => formatNumericValue(value))

  const statusStyles = {
    valid: 'border-dfarm-border bg-dfarm-surface focus-within:border-dfarm-orange focus-within:ring-2 focus-within:ring-dfarm-orange/15',
    warning: 'border-amber-300 bg-amber-50/30 focus-within:border-dfarm-orange focus-within:ring-2 focus-within:ring-dfarm-orange/15',
    error: 'border-rose-300 bg-rose-50/35 focus-within:border-rose-500 focus-within:ring-2 focus-within:ring-rose-500/15',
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

  const displayText = isFocused ? draftStr : formatNumericValue(value)
  const placeholderText = allowEmpty ? '--.-' : '0.0'

  return (
    <div
      className={`h-full rounded-2xl border px-2.5 py-3 sm:p-4 min-[1200px]:px-3 min-[1200px]:py-3.5 min-[1360px]:p-4 shadow-[0_6px_18px_-6px_rgba(33,27,24,0.06)] flex flex-col justify-between gap-2 transition-all min-w-0 ${statusStyles[status]}`}
    >
      {/* Top Header: Aligned Icon Tile + Readable Card Label */}
      <div className="flex items-center gap-2 sm:gap-2.5 min-h-[36px] min-w-0">
        <div
          className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-dfarm-peach/70 border border-dfarm-orange/15 flex items-center justify-center text-dfarm-orange shrink-0"
          title={orderNumber ? `Reading #${orderNumber}` : undefined}
        >
          <Icon className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
        </div>

        <span className="reading-label-size text-dfarm-text-secondary uppercase tracking-wide">
          {label}
        </span>
      </div>

      {/* Primary Measurement Row: Large Bold Number + Clear Separated Unit */}
      <div
        onClick={() => {
          if (editable) inputRef.current?.focus()
        }}
        className={`py-1.5 flex items-baseline gap-1.5 sm:gap-2 min-h-[54px] sm:min-h-[68px] xl:min-h-[76px] min-w-0 ${editable ? 'cursor-text' : ''}`}
      >
        {editable ? (
          <div className="relative inline-block max-w-full min-w-[2.6ch] align-baseline">
            <span
              aria-hidden="true"
              className="invisible whitespace-pre pointer-events-none select-none reading-value-size block"
            >
              {displayText || placeholderText}
            </span>
            <input
              ref={inputRef}
              type="number"
              inputMode="decimal"
              step={step}
              min={min}
              max={max}
              value={displayText}
              placeholder={placeholderText}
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
              className="absolute inset-0 w-full h-full reading-number-input reading-value-size bg-transparent text-dfarm-text focus:outline-none placeholder:text-dfarm-text-muted/50"
            />
          </div>
        ) : (
          <span className="reading-value-size text-dfarm-text whitespace-nowrap">
            {value !== null && Number.isFinite(value)
              ? value.toFixed(resolvedDecimals)
              : '--.-'}
          </span>
        )}
        <span className="reading-unit-size text-dfarm-text-muted shrink-0 select-none">
          {unit}
        </span>
      </div>

      {/* Bottom Status Area: Readable Supporting Text + Status Badge + Derive/Calc Action */}
      <div className="pt-2.5 border-t border-dfarm-border/80 flex flex-col gap-2 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`w-2 h-2 rounded-full shrink-0 ${indicatorColors[status]}`} />
          <span className="reading-note-size text-dfarm-text-secondary">
            {statusNote || (hardwareConnected ? 'Auto Capture' : 'Manual Entry')}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5 min-h-[26px]">
          <span
            className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-bold border shrink-0 ${sourceBadge.cls}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${sourceBadge.dot}`} />
            <span>{sourceBadge.text}</span>
          </span>

          {footerAction && <span className="shrink-0">{footerAction}</span>}
        </div>
      </div>
    </div>
  )
}
