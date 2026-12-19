import type { BadgeVariant } from '@/components/ui'
import { ApiError } from '@/api/client'
import type { SupportedLanguage } from '@/i18n/I18nContext'
import { formatAdminCurrency } from '@/i18n/I18nContext'

/**
 * Converts a rupee number or decimal string to exact integer paise (BigInt-safe for display totals).
 * Avoids floating-point accumulation drift in UI aggregations.
 */
export function toPaiseNumber(amount: number | string | null | undefined): number {
  if (amount === null || amount === undefined || amount === '') return 0
  const val = typeof amount === 'number' ? amount.toFixed(2) : String(amount).trim()
  const isNeg = val.startsWith('-')
  const clean = isNeg ? val.slice(1) : val
  const [whole = '0', fracRaw = ''] = clean.split('.')
  const frac = fracRaw.padEnd(2, '0').slice(0, 2)
  const parsed = Number.parseInt(whole || '0', 10) * 100 + Number.parseInt(frac || '0', 10)
  return isNaN(parsed) ? 0 : isNeg ? -parsed : parsed
}

export function sumRupeesViaPaise(values: Array<number | string | null | undefined>): number {
  const totalPaise = values.reduce<number>((acc, v) => acc + toPaiseNumber(v), 0)
  return Number((totalPaise / 100).toFixed(2))
}

export function formatHrCurrency(amount: number | string | null | undefined, lang: SupportedLanguage): string {
  const normalized = Number((toPaiseNumber(amount) / 100).toFixed(2))
  return formatAdminCurrency(normalized, lang)
}

export function badgeVariantForHrStatus(status: string | undefined | null): BadgeVariant {
  switch (String(status || '').toUpperCase()) {
    case 'ACTIVE':
    case 'APPROVED':
    case 'FINALIZED':
    case 'PAID':
    case 'PRESENT':
    case 'COMPLETED':
      return 'approved'
    case 'UNDER_REVIEW':
    case 'PENDING':
    case 'PENDING_APPROVAL':
    case 'ON_LEAVE':
    case 'HALF_DAY':
    case 'PROCESSING':
      return 'pending'
    case 'REJECTED':
    case 'ABSENT':
    case 'FAILED':
    case 'SUSPENDED':
    case 'TERMINATED':
      return 'rejected'
    case 'INACTIVE':
    case 'CANCELLED':
    case 'DRAFT':
      return 'inactive'
    default:
      return 'neutral'
  }
}

export function extractHrError(err: unknown): { message: string; isForbidden: boolean; isConflict: boolean } {
  if (err instanceof ApiError) {
    return {
      message: err.message || 'Operation failed',
      isForbidden: err.status === 403,
      isConflict: err.status === 409,
    }
  }
  if (err instanceof Error) {
    return {
      message: err.message,
      isForbidden: false,
      isConflict: false,
    }
  }
  return {
    message: 'Unexpected error communicating with backend HR service',
    isForbidden: false,
    isConflict: false,
  }
}
