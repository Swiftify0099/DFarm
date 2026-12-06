import React from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { ClayButton } from './ClayButton'

export interface DatabaseErrorBannerProps {
  title?: string
  error: unknown
  onRetry?: () => void
  className?: string
}

function extractUiErrorDetails(error: unknown): {
  code?: string
  category?: string
  pgCode?: string
  missingColumn?: string
  expectedMigrations?: string[]
  message: string
} {
  const anyErr = error as any
  const message =
    error instanceof Error
      ? error.message
      : typeof anyErr?.message === 'string'
        ? anyErr.message
        : 'Unable to load platform data from central database.'
  const code = typeof anyErr?.code === 'string' ? anyErr.code : undefined
  const category = typeof anyErr?.details?.category === 'string' ? anyErr.details.category : undefined
  const pgCode = typeof anyErr?.details?.pgCode === 'string' ? anyErr.details.pgCode : undefined
  const missingColumn =
    typeof anyErr?.details?.missingColumn === 'string' ? anyErr.details.missingColumn : undefined
  const expectedMigrations = Array.isArray(anyErr?.details?.expectedMigrations)
    ? anyErr.details.expectedMigrations.map((v: unknown) => String(v)).filter(Boolean)
    : undefined
  return { code, category, pgCode, missingColumn, expectedMigrations, message }
}

export const DatabaseErrorBanner: React.FC<DatabaseErrorBannerProps> = ({
  title = 'Central Database Service Issue',
  error,
  onRetry,
  className = '',
}) => {
  const { code, category, pgCode, missingColumn, expectedMigrations, message } = extractUiErrorDetails(error)

  return (
    <div
      role="alert"
      className={`rounded-2xl border border-rose-200 bg-rose-50/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}
    >
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 mt-0.5">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs sm:text-sm font-bold text-rose-900">{title}</h3>
            {code && (
              <span className="px-2 py-0.5 rounded bg-rose-200/80 text-rose-900 font-mono text-[10px] font-bold">
                {code}
              </span>
            )}
            {category && (
              <span className="px-2 py-0.5 rounded bg-white/80 border border-rose-200 text-rose-800 font-mono text-[10px] font-semibold">
                {category}{pgCode ? ` (${pgCode})` : ''}
              </span>
            )}
            {missingColumn && (
              <span className="px-2 py-0.5 rounded bg-white/80 border border-rose-200 text-rose-800 font-mono text-[10px]">
                col: {missingColumn}
              </span>
            )}
            {expectedMigrations && expectedMigrations.length > 0 && (
              <span className="px-2 py-0.5 rounded bg-white/80 border border-rose-200 text-rose-800 font-mono text-[10px]">
                migration: {expectedMigrations.join(', ')}
              </span>
            )}
          </div>
          <p className="text-xs text-rose-800 leading-relaxed">{message}</p>
        </div>
      </div>

      {onRetry && (
        <ClayButton
          variant="outline"
          size="sm"
          onClick={onRetry}
          leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
          className="shrink-0 border-rose-300 text-rose-900 hover:bg-rose-100"
        >
          Retry
        </ClayButton>
      )}
    </div>
  )
}
