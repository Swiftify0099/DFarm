import React, { forwardRef } from 'react'
import clsx from 'clsx'
import { ChevronDown } from 'lucide-react'

export interface ClaySelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string
  error?: string
  hint?: string
  placeholder?: string
  options: { label: string; value: string | number; disabled?: boolean }[]
}

export const ClaySelect = forwardRef<HTMLSelectElement, ClaySelectProps>(
  ({ label, error, hint, placeholder, options, className = '', id, ...props }, ref) => {
    const selectId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined)

    return (
      <div className="w-full flex flex-col gap-1.5 text-left">
        {label && (
          <label htmlFor={selectId} className="text-xs font-semibold text-[#4B6358] uppercase tracking-wider">
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          <select
            id={selectId}
            ref={ref}
            className={clsx(
              'clay-input w-full appearance-none pr-9 cursor-pointer',
              error && 'border-red-400 bg-red-50/30',
              className
            )}
            {...props}
          >
            {placeholder && (
              <option value="" disabled={Boolean(props.required && options.length > 0)}>
                {placeholder}
              </option>
            )}
            {options.map((opt, idx) => (
              <option key={opt.value !== undefined && opt.value !== null && String(opt.value) !== '' ? String(opt.value) : `opt-${idx}`} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))}
          </select>
          <div className="absolute right-3 pointer-events-none text-[#4B6358]">
            <ChevronDown size={16} />
          </div>
        </div>
        {error && <p className="text-xs text-red-600 font-medium mt-0.5">{error}</p>}
        {hint && !error && <p className="text-xs text-[#4B6358] mt-0.5">{hint}</p>}
      </div>
    )
  }
)

ClaySelect.displayName = 'ClaySelect'
