import type { DairyBill } from '@/types'

/**
 * Safely converts an unknown API value into a finite number.
 */
export function toFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : fallback
  }
  return fallback
}

/**
 * Safely formats a numeric value with fixed decimal places without throwing on null/undefined.
 */
export function formatFixed(value: unknown, decimals = 2): string {
  return toFiniteNumber(value, 0).toFixed(decimals)
}

/**
 * Normalizes a bill record returned by `/api/v1/bills` or `/api/v1/bills/generate`
 * into the canonical frontend `DairyBill` shape.
 */
export function normalizeDairyBill(raw: any, defaults: Partial<DairyBill> = {}): DairyBill {
  const source = raw && typeof raw === 'object' ? raw : {}

  const periodStart = String(
    source.periodStart ?? source.cycleStartDate ?? source.startDate ?? defaults.periodStart ?? '',
  )
  const periodEnd = String(
    source.periodEnd ?? source.cycleEndDate ?? source.endDate ?? defaults.periodEnd ?? '',
  )

  const totalMilkVolumeLiters = toFiniteNumber(
    source.totalMilkVolumeLiters ??
      source.totalMilkWeight ??
      source.total_milk_weight ??
      source.totalLiters ??
      defaults.totalMilkVolumeLiters,
    0,
  )

  const totalMilkAmount = toFiniteNumber(
    source.totalMilkAmount ??
      source.grossMilkAmount ??
      source.gross_milk_amount ??
      source.grossAmount ??
      defaults.totalMilkAmount,
    0,
  )

  const totalFeedDeduction = toFiniteNumber(
    source.totalFeedDeduction ??
      source.feedPurchasesDebit ??
      source.feed_purchases_debit ??
      source.feedDeductions ??
      defaults.totalFeedDeduction,
    0,
  )

  const otherAdjustments = toFiniteNumber(
    source.otherAdjustments ?? source.other_adjustments ?? defaults.otherAdjustments,
    0,
  )

  const netPayableAmount = toFiniteNumber(
    source.netPayableAmount ?? source.net_payable_amount ?? defaults.netPayableAmount,
    0,
  )

  const amountPaid = toFiniteNumber(
    source.amountPaid ?? source.amount_paid ?? defaults.amountPaid,
    0,
  )

  const remainingPayable = toFiniteNumber(
    source.remainingPayable ??
      source.remaining_payable ??
      source.outstandingBalance ??
      source.closingBalance ??
      defaults.remainingPayable,
    Math.max(0, netPayableAmount - amountPaid),
  )

  const outstandingBalance = toFiniteNumber(
    source.outstandingBalance ?? remainingPayable ?? defaults.outstandingBalance,
    remainingPayable,
  )

  const billStatus = String(
    source.billStatus ?? source.bill_status ?? defaults.billStatus ?? source.status ?? 'GENERATED',
  )

  const derivedPaymentStatus =
    netPayableAmount <= 0
      ? 'PAID'
      : amountPaid >= netPayableAmount
      ? 'PAID'
      : amountPaid > 0
      ? 'PARTIALLY_PAID'
      : 'UNPAID'

  const paymentStatus = String(
    source.paymentStatus ?? source.payment_status ?? defaults.paymentStatus ?? derivedPaymentStatus,
  ) as DairyBill['paymentStatus']

  const defaultCycle =
    periodStart && periodEnd ? `${periodStart} to ${periodEnd}` : 'Settlement Cycle'

  return {
    id: String(source.id ?? source.billId ?? defaults.id ?? ''),
    billNumber: String(source.billNumber ?? source.bill_number ?? defaults.billNumber ?? 'BILL'),
    dairyId: String(source.dairyId ?? source.organizationId ?? defaults.dairyId ?? ''),
    customerId: String(source.customerId ?? source.customer_id ?? defaults.customerId ?? ''),
    customerCode: String(source.customerCode ?? source.farmerCode ?? source.farmer_code ?? defaults.customerCode ?? '—'),
    customerName: String(source.customerName ?? source.fullName ?? source.full_name ?? defaults.customerName ?? 'Farmer'),
    periodStart,
    periodEnd,
    cycleName: String(
      source.cycleName ??
        source.periodName ??
        source.period_name ??
        source.cycleLabel ??
        defaults.cycleName ??
        defaultCycle,
    ),
    totalMilkVolumeLiters,
    totalMilkAmount,
    totalFeedDeduction,
    otherAdjustments,
    netPayableAmount,
    amountPaid,
    remainingPayable,
    outstandingBalance,
    billStatus,
    paymentStatus,
    status: String(
      paymentStatus === 'PAID'
        ? 'PAID'
        : source.status ?? billStatus ?? defaults.status ?? 'GENERATED',
    ) as DairyBill['status'],
    generatedAt: String(source.generatedAt ?? source.createdAt ?? defaults.generatedAt ?? new Date().toISOString()),
    generatedBy: String(source.generatedBy ?? defaults.generatedBy ?? 'System'),
    paidAt: source.paidAt ?? source.paid_at ?? null,
    lastPaymentReference: source.lastPaymentReference ?? source.last_payment_reference ?? null,
    settledAt: source.settledAt ?? source.paidAt ?? defaults.settledAt,
    notes: source.notes ?? defaults.notes,
    items: Array.isArray(source.items) ? source.items : defaults.items,
  }
}

/**
 * Maps a bill status to the ClayBadge variant.
 */
export function getBillBadgeVariant(status: string): 'approved' | 'pending' | 'rejected' {
  switch (String(status || '').toUpperCase()) {
    case 'PAID':
    case 'SETTLED':
    case 'APPROVED':
    case 'FINALIZED':
      return 'approved'
    case 'GENERATED':
    case 'DRAFT':
    case 'GENERATING':
    case 'UNDER_REVIEW':
    case 'PARTIALLY_PAID':
    case 'UNPAID':
      return 'pending'
    default:
      return 'rejected'
  }
}
