// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// CANONICAL FARMER FINANCIAL ACCOUNTING ENGINE
// ==============================================================================
// Single authoritative paise-safe calculation engine shared by:
//   - Legacy POST /api/v1/bills/generate (bills.routes.ts)
//   - BillingService.generateBills() & calculateCustomerStatementPreview()
//   - SettlementCalculationService.calculateSettlement()
//
// GUARANTEES:
//   1. Exact integer paise arithmetic (zero IEEE-754 floating-point drift).
//   2. Authoritative Dairy IANA timezone date bucketing for all transactions;
//      milk collections always use milk_collections.business_date; scheduled
//      advance installments always use customer_advance_installments.due_date.
//   3. Explicit ledger transaction whitelist (includes FEED_REPAYMENT_CREDIT,
//      FEED_RETURN_CREDIT, ADVANCE_INSTALLMENT_DEBIT, reversals & adjustments).
//      Unknown transaction types emit explicit audit warnings (never ignored).
//   4. Zero double-counting between milk_collections & MILK_COLLECTION_CREDIT,
//      between customer_payments & PAYMENT_PAYOUT_DEBIT, between
//      customer_deductions & ledger_transactions, and between legacy vs
//      installment-schedule advances.
//   5. Negative closing balances carry forward cleanly; Net Payable is always
//      MAX(0, Closing Balance) and Amount Due to Dairy is MAX(0, -Closing Balance).
// ==============================================================================

import {
  DEFAULT_DAIRY_TIMEZONE,
  formatDateInTimeZone,
  fromPaise,
  toPaiseHalfUp,
} from '@dfarm/shared-types';
import { BadRequestError } from '../../shared/errors/app-error.js';

export const ISO_DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface SqlQueryable {
  query(text: string, params?: any[]): Promise<{ rows: any[] }>;
}

export type CanonicalDirection = 'CREDIT' | 'DEBIT';

export type CanonicalLedgerCategory =
  | 'MILK_COLLECTION'
  | 'FEED_PURCHASE'
  | 'FEED_REPAYMENT'
  | 'FEED_RETURN'
  | 'LEGACY_ADVANCE'
  | 'ADVANCE_INSTALLMENT'
  | 'ADVANCE_RECOVERY_CREDIT'
  | 'ADVANCE_RECOVERY_REVERSAL'
  | 'AUTHORIZED_DEDUCTION'
  | 'RETAIL_DAIRY_SALE_DEBIT'
  | 'BONUS_INCENTIVE'
  | 'ADJUSTMENT_CREDIT'
  | 'ADJUSTMENT_DEBIT'
  | 'SETTLED_PAYOUT'
  | 'PAYOUT_REVERSAL'
  | 'COLLECTION_REVERSAL'
  | 'OPENING_BALANCE_ENTRY';

export interface CanonicalWhitelistSpec {
  direction: CanonicalDirection;
  category: CanonicalLedgerCategory;
  billItemType:
    | 'MILK_COLLECTION'
    | 'FEED_PURCHASE'
    | 'FEED_REPAYMENT'
    | 'FEED_RETURN'
    | 'ADVANCE_RECOVERY'
    | 'DEDUCTION'
    | 'SETTLED_PAYMENT'
    | 'INCENTIVE_CREDIT'
    | 'LEDGER_ADJUSTMENT';
}

export const CANONICAL_LEDGER_TYPE_WHITELIST: Readonly<Record<string, CanonicalWhitelistSpec>> = {
  // Milk collections (reconciled against milk_collections.total_amount; never double-counted)
  MILK_COLLECTION_CREDIT: { direction: 'CREDIT', category: 'MILK_COLLECTION', billItemType: 'MILK_COLLECTION' },
  COLLECTION_REVERSAL_DEBIT: { direction: 'DEBIT', category: 'COLLECTION_REVERSAL', billItemType: 'LEDGER_ADJUSTMENT' },

  // Feed accounting lifecycle (credit purchases vs repayments vs ledger returns)
  FEED_PURCHASE_DEBIT: { direction: 'DEBIT', category: 'FEED_PURCHASE', billItemType: 'FEED_PURCHASE' },
  FEED_REPAYMENT_CREDIT: { direction: 'CREDIT', category: 'FEED_REPAYMENT', billItemType: 'FEED_REPAYMENT' },
  FEED_RETURN_CREDIT: { direction: 'CREDIT', category: 'FEED_RETURN', billItemType: 'FEED_RETURN' },

  // Advances (legacy full-principal vs new installment schedule)
  ADVANCE_DEBIT: { direction: 'DEBIT', category: 'LEGACY_ADVANCE', billItemType: 'ADVANCE_RECOVERY' },
  CUSTOMER_ADVANCE_DEBIT: { direction: 'DEBIT', category: 'LEGACY_ADVANCE', billItemType: 'ADVANCE_RECOVERY' },
  ADVANCE_INSTALLMENT_DEBIT: { direction: 'DEBIT', category: 'ADVANCE_INSTALLMENT', billItemType: 'ADVANCE_RECOVERY' },
  ADVANCE_RECOVERY_CREDIT: { direction: 'CREDIT', category: 'ADVANCE_RECOVERY_CREDIT', billItemType: 'ADVANCE_RECOVERY' },
  ADVANCE_RECOVERY_REVERSAL_DEBIT: { direction: 'DEBIT', category: 'ADVANCE_RECOVERY_REVERSAL', billItemType: 'ADVANCE_RECOVERY' },

  // Authorized deductions & milk debit sales
  DEDUCTION_DEBIT: { direction: 'DEBIT', category: 'AUTHORIZED_DEDUCTION', billItemType: 'DEDUCTION' },
  AUTHORIZED_DEDUCTION_DEBIT: { direction: 'DEBIT', category: 'AUTHORIZED_DEDUCTION', billItemType: 'DEDUCTION' },
  RETAIL_MILK_SALE_DEBIT: { direction: 'DEBIT', category: 'RETAIL_DAIRY_SALE_DEBIT', billItemType: 'DEDUCTION' },
  DAIRY_MILK_SALE_DEBIT: { direction: 'DEBIT', category: 'RETAIL_DAIRY_SALE_DEBIT', billItemType: 'DEDUCTION' },

  // Incentives & annual bonuses
  CUSTOMER_INCENTIVE_CREDIT: { direction: 'CREDIT', category: 'BONUS_INCENTIVE', billItemType: 'INCENTIVE_CREDIT' },
  ANNUAL_BONUS_CREDIT: { direction: 'CREDIT', category: 'BONUS_INCENTIVE', billItemType: 'INCENTIVE_CREDIT' },
  ANNUAL_BONUS_REVERSAL_DEBIT: { direction: 'DEBIT', category: 'ADJUSTMENT_DEBIT', billItemType: 'LEDGER_ADJUSTMENT' },

  // Adjustments, retail credits, receipts & bill reversals
  LEDGER_ADJUSTMENT_CREDIT: { direction: 'CREDIT', category: 'ADJUSTMENT_CREDIT', billItemType: 'LEDGER_ADJUSTMENT' },
  APPROVED_ADJUSTMENT_CREDIT: { direction: 'CREDIT', category: 'ADJUSTMENT_CREDIT', billItemType: 'LEDGER_ADJUSTMENT' },
  RETAIL_MILK_RETURN_CREDIT: { direction: 'CREDIT', category: 'ADJUSTMENT_CREDIT', billItemType: 'LEDGER_ADJUSTMENT' },
  RETAIL_MILK_PAYMENT_CREDIT: { direction: 'CREDIT', category: 'ADJUSTMENT_CREDIT', billItemType: 'LEDGER_ADJUSTMENT' },
  RETAIL_MILK_SALE_REVERSAL_CREDIT: { direction: 'CREDIT', category: 'ADJUSTMENT_CREDIT', billItemType: 'LEDGER_ADJUSTMENT' },
  CUSTOMER_RECEIPT_CREDIT: { direction: 'CREDIT', category: 'ADJUSTMENT_CREDIT', billItemType: 'LEDGER_ADJUSTMENT' },
  BILL_REVERSAL_CREDIT: { direction: 'CREDIT', category: 'ADJUSTMENT_CREDIT', billItemType: 'LEDGER_ADJUSTMENT' },
  OPENING_BALANCE_CREDIT: { direction: 'CREDIT', category: 'OPENING_BALANCE_ENTRY', billItemType: 'LEDGER_ADJUSTMENT' },

  LEDGER_ADJUSTMENT_DEBIT: { direction: 'DEBIT', category: 'ADJUSTMENT_DEBIT', billItemType: 'LEDGER_ADJUSTMENT' },
  APPROVED_ADJUSTMENT_DEBIT: { direction: 'DEBIT', category: 'ADJUSTMENT_DEBIT', billItemType: 'LEDGER_ADJUSTMENT' },
  RECEIPT_REVERSAL_DEBIT: { direction: 'DEBIT', category: 'ADJUSTMENT_DEBIT', billItemType: 'LEDGER_ADJUSTMENT' },
  BILL_REVERSAL_DEBIT: { direction: 'DEBIT', category: 'ADJUSTMENT_DEBIT', billItemType: 'LEDGER_ADJUSTMENT' },
  OPENING_BALANCE_DEBIT: { direction: 'DEBIT', category: 'OPENING_BALANCE_ENTRY', billItemType: 'LEDGER_ADJUSTMENT' },

  // Payouts & bank settlement reversals
  PAYMENT_PAYOUT_DEBIT: { direction: 'DEBIT', category: 'SETTLED_PAYOUT', billItemType: 'SETTLED_PAYMENT' },
  PAYOUT_SETTLEMENT_DEBIT: { direction: 'DEBIT', category: 'SETTLED_PAYOUT', billItemType: 'SETTLED_PAYMENT' },
  PAYOUT_REVERSAL_CREDIT: { direction: 'CREDIT', category: 'PAYOUT_REVERSAL', billItemType: 'SETTLED_PAYMENT' },
};

export const ELIGIBLE_COLLECTION_STATUSES = new Set(['COMPLETED', 'ADJUSTED', 'APPROVED']);
export const PENDING_PAYOUT_RESERVATION_STATUSES = [
  'DRAFT',
  'CALCULATED',
  'PENDING_APPROVAL',
  'UNDER_REVIEW',
  'APPROVED',
  'SUBMITTED',
  'SUBMITTED_TO_BANK',
  'PROCESSING',
];

export interface CanonicalAccountingWarning {
  code: string;
  message: string;
  referenceId?: string | null;
  transactionType?: string | null;
}

export interface CanonicalMilkCollectionLine {
  id: string;
  businessDate: string;
  shiftType: string | null;
  milkCategory: string;
  netWeight: number;
  measurementUnit: 'KG' | 'LITERS';
  fatPercentage: number | null;
  snfPercentage: number | null;
  clrDensity: number | null;
  appliedRatePerUnit: number | null;
  amountPaise: number;
  amount: number;
  transactionStatus: string;
}

export interface CanonicalLedgerLineItem {
  id: string;
  transactionType: string;
  category: CanonicalLedgerCategory;
  billItemType: CanonicalWhitelistSpec['billItemType'];
  direction: CanonicalDirection;
  businessDate: string;
  referenceEntity: string | null;
  referenceId: string | null;
  amountPaise: number;
  amount: number;
  description: string;
  sourceTable: 'ledger_transactions' | 'customer_deductions' | 'customer_payments' | 'customer_advance_installments';
}

export interface CanonicalDueInstallmentLine {
  id: string;
  advanceId: string;
  advanceNumber: string | null;
  installmentNumber: number;
  dueDate: string;
  amountPaise: number;
  amount: number;
  status: string;
  accountingMode: string;
}

export interface CanonicalFarmerAccountingResult {
  farmerId: string;
  dairyId: string;
  centerId: string;
  dairyTimezone: string;
  periodStart: string;
  periodEnd: string;

  // Authoritative integer paise values
  openingBalancePaise: number;
  milkCollectionCreditsPaise: number;
  milkCollectionLedgerCreditsPaise: number;
  collectionVsLedgerDiffPaise: number;
  feedPurchaseDebitsPaise: number;
  feedRepaymentCreditsPaise: number;
  feedReturnCreditsPaise: number;
  feedNetDebitPaise: number;
  advanceInstallmentDebitsPostedPaise: number;
  advanceInstallmentDebitsPendingPaise: number;
  advanceInstallmentDebitsPaise: number;
  legacyAdvanceDebitsPaise: number;
  otherAuthorizedDebitsPaise: number;
  deductionDebitsPaise: number;
  bonusCreditsPaise: number;
  otherCreditsPaise: number;
  otherDebitsPaise: number;
  payoutReversalsPaise: number;
  settledPayoutsPaise: number;
  pendingPayoutReservationsPaise: number;
  totalCreditsPaise: number;
  totalDebitsPaise: number;
  closingBalancePaise: number;
  netPayablePaise: number;
  remainingDuePaise: number;
  amountDueToDairyPaise: number;
  availableForNewBatchPaise: number;

  // Exact rupee projections derived from integer paise
  openingBalance: number;
  milkCollectionCredits: number;
  milkQuantity: number;
  milkQuantityLiters: number;
  collectionCount: number;
  cowWeight: number;
  cowAmountPaise: number;
  cowAmount: number;
  cowCount: number;
  buffaloWeight: number;
  buffaloAmountPaise: number;
  buffaloAmount: number;
  buffaloCount: number;
  feedPurchaseDebits: number;
  feedRepaymentCredits: number;
  feedReturnCredits: number;
  feedNetDebit: number;
  advanceInstallmentDebits: number;
  legacyAdvanceDebits: number;
  otherAuthorizedDebits: number;
  bonusCredits: number;
  otherCredits: number;
  otherDebits: number;
  payoutReversals: number;
  settledPayouts: number;
  pendingPayoutReservations: number;
  totalCredits: number;
  totalDebits: number;
  closingBalance: number;
  netPayable: number;
  remainingDue: number;
  amountDueToDairy: number;
  availableForNewBatch: number;
  isNegativeBalance: boolean;

  // Traceability & audit collections
  milkCollections: CanonicalMilkCollectionLine[];
  ledgerLineItems: CanonicalLedgerLineItem[];
  pendingDueInstallments: CanonicalDueInstallmentLine[];
  unbilledDeductionIds: string[];
  sourceCollectionIds: string[];
  sourceLedgerTransactionIds: string[];
  sourceInstallmentIds: string[];
  sourcePendingPayoutIds: string[];
  warnings: CanonicalAccountingWarning[];
  reconciliationErrors: CanonicalAccountingWarning[];
}

export function normalizeIsoDateOnly(value: unknown): string {
  if (!value) return '';
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  const s = String(value).trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  return match ? match[1]! : s;
}

export function validateStrictBillingPeriodDates(periodStart: unknown, periodEnd: unknown): {
  periodStart: string;
  periodEnd: string;
} {
  const start = typeof periodStart === 'string' ? periodStart.trim() : '';
  const end = typeof periodEnd === 'string' ? periodEnd.trim() : '';
  if (!start || !end) {
    throw new BadRequestError(
      'Both periodStart and periodEnd dates are required (YYYY-MM-DD). Default full-year periods are prohibited.',
      'INVALID_BILLING_PERIOD_DATES'
    );
  }
  if (!ISO_DATE_ONLY_RE.test(start) || !ISO_DATE_ONLY_RE.test(end)) {
    throw new BadRequestError(
      'periodStart and periodEnd must use strict YYYY-MM-DD format.',
      'INVALID_BILLING_PERIOD_DATES'
    );
  }
  const startMs = Date.parse(`${start}T00:00:00.000Z`);
  const endMs = Date.parse(`${end}T00:00:00.000Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    throw new BadRequestError('Invalid calendar date supplied for billing period.', 'INVALID_BILLING_PERIOD_DATES');
  }
  if (new Date(startMs).toISOString().slice(0, 10) !== start || new Date(endMs).toISOString().slice(0, 10) !== end) {
    throw new BadRequestError('Non-existent calendar date supplied for billing period.', 'INVALID_BILLING_PERIOD_DATES');
  }
  if (start > end) {
    throw new BadRequestError('periodStart cannot be after periodEnd.', 'INVALID_DATE_RANGE');
  }
  return { periodStart: start, periodEnd: end };
}

function roundQty2(val: number): number {
  return Math.round((val + Math.sign(val) * Number.EPSILON) * 100) / 100;
}

export function sumPaise(values: Array<number | string | null | undefined>): number {
  let total = 0;
  for (const v of values) {
    if (v === null || v === undefined || v === '') continue;
    const n = Number(v);
    if (!Number.isFinite(n)) continue;
    total += toPaiseHalfUp(n);
  }
  return total;
}

export function parsePaiseStrict(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return toPaiseHalfUp(n);
}

/**
 * Deterministic check: resolves the authoritative Dairy IANA timezone from organizations table.
 */
export async function resolveDairyTimezone(db: SqlQueryable, organizationId: string): Promise<string> {
  try {
    const res = await db.query(
      `SELECT timezone FROM organizations WHERE id = $1 LIMIT 1;`,
      [organizationId]
    );
    const tz = String(res.rows[0]?.timezone || '').trim();
    if (tz) {
      // Validate timezone identifier
      new Intl.DateTimeFormat('en-CA', { timeZone: tz });
      return tz;
    }
  } catch {
    // Fallback strictly to DEFAULT_DAIRY_TIMEZONE (Asia/Kolkata)
  }
  return DEFAULT_DAIRY_TIMEZONE;
}

/**
 * Resolves a timestamp into a YYYY-MM-DD business date inside the configured Dairy timezone.
 */
export function resolveBusinessDateInDairyTz(timestamp: unknown, dairyTimezone: string): string {
  if (!timestamp) return '';
  if (typeof timestamp === 'string' && ISO_DATE_ONLY_RE.test(timestamp.trim())) {
    return timestamp.trim();
  }
  return formatDateInTimeZone(timestamp instanceof Date ? timestamp : String(timestamp), dairyTimezone);
}

export interface CalculateFarmerAccountingParams {
  organizationId: string;
  customerId: string;
  centerId: string;
  periodStart: string;
  periodEnd: string;
  dairyTimezone?: string;
  existingBillId?: string | null;
  includePendingInstallments?: boolean;
  strictMilkLedgerParity?: boolean;
}

export class CanonicalFarmerAccountingService {
  /**
   * Computes the single authoritative financial breakdown for a farmer over an
   * inclusive [periodStart, periodEnd] range in the configured Dairy timezone.
   */
  public static async calculateForFarmer(
    db: SqlQueryable,
    params: CalculateFarmerAccountingParams
  ): Promise<CanonicalFarmerAccountingResult> {
    const { periodStart, periodEnd } = validateStrictBillingPeriodDates(
      params.periodStart,
      params.periodEnd
    );
    const organizationId = params.organizationId.trim();
    const customerId = params.customerId.trim();
    const centerId = params.centerId.trim();
    const dairyTimezone = params.dairyTimezone || (await resolveDairyTimezone(db, organizationId));
    const includePendingInstallments = params.includePendingInstallments !== false;

    const warnings: CanonicalAccountingWarning[] = [];
    const reconciliationErrors: CanonicalAccountingWarning[] = [];

    // 1. Fetch ALL milk_collections for this customer/org (to map business_date & detect reversals)
    const allCollRes = await db.query(
      `SELECT id, center_id, business_date, shift_type, milk_category, net_weight,
              volume_liters, measurement_unit, pricing_unit,
              fat_percentage, snf_percentage, clr_density, applied_rate_per_unit,
              total_amount, transaction_status, created_at
       FROM milk_collections
       WHERE organization_id = $1
         AND customer_id = $2
       ORDER BY business_date ASC, created_at ASC;`,
      [organizationId, customerId]
    ).catch(async (err: any) => {
      if (err?.code !== '42703') throw err;
      return db.query(
        `SELECT id, center_id, business_date, shift_type, milk_category, net_weight,
                measurement_unit, pricing_unit,
                fat_percentage, snf_percentage, applied_rate_per_unit,
                total_amount, transaction_status, created_at
         FROM milk_collections
         WHERE organization_id = $1
           AND customer_id = $2
         ORDER BY business_date ASC, created_at ASC;`,
        [organizationId, customerId]
      );
    });

    const collectionById = new Map<string, any>();
    const milkCollections: CanonicalMilkCollectionLine[] = [];
    let cowWeight = 0;
    let cowAmountPaise = 0;
    let cowCount = 0;
    let buffaloWeight = 0;
    let buffaloAmountPaise = 0;
    let buffaloCount = 0;
    let milkQuantityLiters = 0;
    let milkCollectionCreditsPaise = 0;

    for (const mc of allCollRes.rows) {
      collectionById.set(String(mc.id), mc);
      const bDate = normalizeIsoDateOnly(mc.business_date);
      const status = String(mc.transaction_status || 'COMPLETED').trim().toUpperCase();
      if (bDate < periodStart || bDate > periodEnd) continue;
      if (!ELIGIBLE_COLLECTION_STATUSES.has(status)) continue;

      if (mc.center_id && String(mc.center_id) !== centerId) {
        reconciliationErrors.push({
          code: 'CROSS_CENTER_COLLECTION_DETECTED',
          message: `Collection ${mc.id} belongs to center ${mc.center_id}, expected ${centerId}.`,
          referenceId: String(mc.id),
        });
        continue;
      }

      const amountPaise = parsePaiseStrict(mc.total_amount);
      const netWeight = Number(mc.net_weight ?? 0);
      const vol = mc.volume_liters != null ? Number(mc.volume_liters) : netWeight;
      const unitRaw = String(
        mc.measurement_unit || (mc.pricing_unit === 'PER_LITER' ? 'LITERS' : 'KG')
      ).toUpperCase();
      const measurementUnit: 'KG' | 'LITERS' = unitRaw === 'LITERS' ? 'LITERS' : 'KG';
      const category = String(mc.milk_category || 'COW').toUpperCase();

      milkCollectionCreditsPaise += amountPaise;
      milkQuantityLiters += vol;
      if (category === 'BUFFALO') {
        buffaloWeight += netWeight;
        buffaloAmountPaise += amountPaise;
        buffaloCount += 1;
      } else {
        cowWeight += netWeight;
        cowAmountPaise += amountPaise;
        cowCount += 1;
      }

      milkCollections.push({
        id: String(mc.id),
        businessDate: bDate,
        shiftType: mc.shift_type ? String(mc.shift_type) : null,
        milkCategory: category,
        netWeight,
        measurementUnit,
        fatPercentage: mc.fat_percentage != null ? Number(mc.fat_percentage) : null,
        snfPercentage: mc.snf_percentage != null ? Number(mc.snf_percentage) : null,
        clrDensity: mc.clr_density != null ? Number(mc.clr_density) : null,
        appliedRatePerUnit: mc.applied_rate_per_unit != null ? Number(mc.applied_rate_per_unit) : null,
        amountPaise,
        amount: fromPaise(amountPaise),
        transactionStatus: status,
      });
    }

    // 2. Fetch ALL immutable ledger_transactions for this customer/org & bucket by Dairy timezone date
    const allTxnRes = await db.query(
      `SELECT id, center_id, transaction_type, direction, amount, balance_after,
              reference_entity, reference_id, description, created_at
       FROM ledger_transactions
       WHERE organization_id = $1
         AND customer_id = $2
       ORDER BY created_at ASC, id ASC;`,
      [organizationId, customerId]
    );

    let openingBalancePaise = 0;
    let milkCollectionLedgerCreditsPaise = 0;
    let milkCollectionLedgerNetAdjustPaise = 0;
    let feedPurchaseDebitsPaise = 0;
    let feedRepaymentCreditsPaise = 0;
    let feedReturnCreditsPaise = 0;
    let advanceInstallmentDebitsPostedPaise = 0;
    let legacyAdvanceDebitsPaise = 0;
    let advanceRecoveryCreditsPaise = 0;
    let advanceRecoveryReversalsPaise = 0;
    let deductionDebitsPaise = 0;
    let retailDairySaleDebitsPaise = 0;
    let bonusCreditsPaise = 0;
    let otherAdjustmentCreditsPaise = 0;
    let otherAdjustmentDebitsPaise = 0;
    let settledPayoutsPaise = 0;
    let payoutReversalsPaise = 0;
    let priorPeriodCollectionReversalsPaise = 0;

    const ledgerLineItems: CanonicalLedgerLineItem[] = [];
    const sourceLedgerTransactionIds: string[] = [];
    const payoutRefIdsInLedger = new Set<string>();
    const deductionRefIdsInLedger = new Set<string>();

    for (const tx of allTxnRes.rows) {
      const txId = String(tx.id);
      const txType = String(tx.transaction_type || '').trim().toUpperCase();
      const rawDir = String(tx.direction || '').trim().toUpperCase();
      const refEntity = tx.reference_entity ? String(tx.reference_entity).trim().toUpperCase() : null;
      const refId = tx.reference_id ? String(tx.reference_id) : null;
      const amtPaise = parsePaiseStrict(tx.amount);
      const signedPaise = rawDir === 'CREDIT' ? amtPaise : -amtPaise;

      // Authoritative business date: for MILK_COLLECTION rows, prefer milk_collections.business_date
      let effDate = resolveBusinessDateInDairyTz(tx.created_at, dairyTimezone);
      const linkedColl = refEntity === 'MILK_COLLECTION' && refId ? collectionById.get(refId) : null;
      if (linkedColl?.business_date) {
        effDate = normalizeIsoDateOnly(linkedColl.business_date);
      }

      if (txType === 'PAYMENT_PAYOUT_DEBIT' || txType === 'PAYOUT_SETTLEMENT_DEBIT') {
        if (refId) payoutRefIdsInLedger.add(refId);
      }
      if (txType === 'DEDUCTION_DEBIT' || txType === 'AUTHORIZED_DEDUCTION_DEBIT') {
        if (refId) deductionRefIdsInLedger.add(refId);
      }

      if (effDate < periodStart) {
        openingBalancePaise += signedPaise;
        continue;
      }
      if (effDate > periodEnd) {
        continue;
      }

      // Period transaction: validate against canonical whitelist
      const spec = CANONICAL_LEDGER_TYPE_WHITELIST[txType];
      if (!spec) {
        warnings.push({
          code: 'UNKNOWN_LEDGER_TRANSACTION_TYPE',
          message: `Unknown ledger transaction_type '${txType}' (id: ${txId}) encountered in period ${periodStart}..${periodEnd}.`,
          referenceId: txId,
          transactionType: txType,
        });
        continue;
      }

      if (rawDir !== spec.direction) {
        reconciliationErrors.push({
          code: 'LEDGER_DIRECTION_MISMATCH',
          message: `Transaction ${txId} (${txType}) has direction '${rawDir}', expected '${spec.direction}'.`,
          referenceId: txId,
          transactionType: txType,
        });
        continue;
      }

      sourceLedgerTransactionIds.push(txId);

      // Milk collection reconciliation (never double-counted against milk_collections sum)
      if (spec.category === 'MILK_COLLECTION') {
        if (linkedColl && !ELIGIBLE_COLLECTION_STATUSES.has(String(linkedColl.transaction_status || '').toUpperCase())) {
          // Collection was reversed/cancelled within same period -> ignore credit in parity check if paired
          continue;
        }
        milkCollectionLedgerCreditsPaise += amtPaise;
        continue;
      }

      if (spec.category === 'COLLECTION_REVERSAL') {
        if (linkedColl) {
          const collDate = normalizeIsoDateOnly(linkedColl.business_date);
          if (collDate < periodStart) {
            // Reversing a collection that was already in opening balance!
            priorPeriodCollectionReversalsPaise += amtPaise;
            ledgerLineItems.push({
              id: txId,
              transactionType: txType,
              category: spec.category,
              billItemType: spec.billItemType,
              direction: spec.direction,
              businessDate: effDate,
              referenceEntity: refEntity,
              referenceId: refId,
              amountPaise: amtPaise,
              amount: fromPaise(amtPaise),
              description: String(tx.description || 'Prior collection reversal'),
              sourceTable: 'ledger_transactions',
            });
          }
          // Same-period reversed collections are already excluded from milkCollections.
        } else {
          priorPeriodCollectionReversalsPaise += amtPaise;
          ledgerLineItems.push({
            id: txId,
            transactionType: txType,
            category: spec.category,
            billItemType: spec.billItemType,
            direction: spec.direction,
            businessDate: effDate,
            referenceEntity: refEntity,
            referenceId: refId,
            amountPaise: amtPaise,
            amount: fromPaise(amtPaise),
            description: String(tx.description || 'Collection reversal'),
            sourceTable: 'ledger_transactions',
          });
        }
        continue;
      }

      // Skip MILK_COLLECTION adjustment deltas already reflected in milk_collections.total_amount
      if (
        refEntity === 'MILK_COLLECTION' &&
        (spec.category === 'ADJUSTMENT_CREDIT' || spec.category === 'ADJUSTMENT_DEBIT')
      ) {
        milkCollectionLedgerNetAdjustPaise += spec.direction === 'CREDIT' ? amtPaise : -amtPaise;
        continue;
      }

      switch (spec.category) {
        case 'FEED_PURCHASE':
          feedPurchaseDebitsPaise += amtPaise;
          break;
        case 'FEED_REPAYMENT':
          feedRepaymentCreditsPaise += amtPaise;
          break;
        case 'FEED_RETURN':
          feedReturnCreditsPaise += amtPaise;
          break;
        case 'ADVANCE_INSTALLMENT':
          advanceInstallmentDebitsPostedPaise += amtPaise;
          break;
        case 'LEGACY_ADVANCE':
          legacyAdvanceDebitsPaise += amtPaise;
          break;
        case 'ADVANCE_RECOVERY_CREDIT':
          advanceRecoveryCreditsPaise += amtPaise;
          break;
        case 'ADVANCE_RECOVERY_REVERSAL':
          advanceRecoveryReversalsPaise += amtPaise;
          break;
        case 'AUTHORIZED_DEDUCTION':
          deductionDebitsPaise += amtPaise;
          break;
        case 'RETAIL_DAIRY_SALE_DEBIT':
          retailDairySaleDebitsPaise += amtPaise;
          break;
        case 'BONUS_INCENTIVE':
          bonusCreditsPaise += amtPaise;
          break;
        case 'ADJUSTMENT_CREDIT':
        case 'OPENING_BALANCE_ENTRY':
          if (spec.direction === 'CREDIT') otherAdjustmentCreditsPaise += amtPaise;
          else otherAdjustmentDebitsPaise += amtPaise;
          break;
        case 'ADJUSTMENT_DEBIT':
          otherAdjustmentDebitsPaise += amtPaise;
          break;
        case 'SETTLED_PAYOUT':
          settledPayoutsPaise += amtPaise;
          break;
        case 'PAYOUT_REVERSAL':
          payoutReversalsPaise += amtPaise;
          break;
      }

      ledgerLineItems.push({
        id: txId,
        transactionType: txType,
        category: spec.category,
        billItemType: spec.billItemType,
        direction: spec.direction,
        businessDate: effDate,
        referenceEntity: refEntity,
        referenceId: refId,
        amountPaise: amtPaise,
        amount: fromPaise(amtPaise),
        description: String(tx.description || txType.replace(/_/g, ' ')),
        sourceTable: 'ledger_transactions',
      });
    }

    // 3. Reconcile SUM(milk_collections.total_amount) vs authoritative MILK_COLLECTION_CREDIT ledger sum
    const effectiveLedgerMilkCreditsPaise = milkCollectionLedgerCreditsPaise + milkCollectionLedgerNetAdjustPaise;
    const collectionVsLedgerDiffPaise = milkCollectionCreditsPaise - effectiveLedgerMilkCreditsPaise;
    if (collectionVsLedgerDiffPaise !== 0) {
      const errEntry: CanonicalAccountingWarning = {
        code: 'MILK_COLLECTION_VS_LEDGER_MISMATCH',
        message: `Milk collections sum ₹${fromPaise(milkCollectionCreditsPaise).toFixed(2)} differs from ledger milk credits ₹${fromPaise(effectiveLedgerMilkCreditsPaise).toFixed(2)} (diff: ₹${fromPaise(collectionVsLedgerDiffPaise).toFixed(2)}).`,
        referenceId: customerId,
      };
      reconciliationErrors.push(errEntry);
    }

    // 4. Scheduled due advance installments (INSTALLMENT_SCHEDULE advances only — never legacy!)
    const pendingDueInstallments: CanonicalDueInstallmentLine[] = [];
    let advanceInstallmentDebitsPendingPaise = 0;
    if (includePendingInstallments) {
      try {
        const instRes = await db.query(
          `SELECT i.id, i.advance_id, i.installment_number, i.due_date,
                  i.principal_amount, i.recovered_amount, i.status,
                  ca.advance_number, ca.accounting_mode
           FROM customer_advance_installments i
           JOIN customer_advances ca ON ca.id = i.advance_id
           WHERE i.organization_id = $1
             AND i.customer_id = $2
             AND i.status = 'DUE'
             AND i.due_date >= $3::date
             AND i.due_date <= $4::date
             AND ca.status = 'ACTIVE'
             AND ca.accounting_mode = 'INSTALLMENT_SCHEDULE'
           ORDER BY i.due_date ASC, i.installment_number ASC;`,
          [organizationId, customerId, periodStart, periodEnd]
        );
        for (const row of instRes.rows) {
          const remainingPaise = Math.max(0, parsePaiseStrict(row.principal_amount) - parsePaiseStrict(row.recovered_amount));
          if (remainingPaise <= 0) continue;
          advanceInstallmentDebitsPendingPaise += remainingPaise;
          pendingDueInstallments.push({
            id: String(row.id),
            advanceId: String(row.advance_id),
            advanceNumber: row.advance_number ? String(row.advance_number) : null,
            installmentNumber: Number(row.installment_number),
            dueDate: normalizeIsoDateOnly(row.due_date),
            amountPaise: remainingPaise,
            amount: fromPaise(remainingPaise),
            status: String(row.status),
            accountingMode: String(row.accounting_mode),
          });
        }
      } catch (err: any) {
        if (err?.code !== '42P01' && err?.code !== '42703') {
          throw err;
        }
      }
    }

    // 5. Check customer_deductions rows NOT yet posted in ledger_transactions (prevents double counting!)
    const unbilledDeductionIds: string[] = [];
    try {
      const dedRes = await db.query(
        `SELECT id, deduction_category, amount, description, created_at, is_applied_to_bill, applied_bill_id
         FROM customer_deductions
         WHERE customer_id = $1
           AND center_id = $2;`,
        [customerId, centerId]
      );
      for (const d of dedRes.rows) {
        const dedId = String(d.id);
        // Skip deductions already represented in ledger_transactions
        if (deductionRefIdsInLedger.has(dedId)) continue;
        const dDate = resolveBusinessDateInDairyTz(d.created_at, dairyTimezone);
        const matchesPeriod = dDate >= periodStart && dDate <= periodEnd;
        const matchesCarryover = !d.is_applied_to_bill && dDate <= periodEnd;
        const matchesReplay = Boolean(params.existingBillId && d.applied_bill_id === params.existingBillId);
        if (!matchesPeriod && !matchesCarryover && !matchesReplay) continue;

        const amtPaise = parsePaiseStrict(d.amount);
        deductionDebitsPaise += amtPaise;
        unbilledDeductionIds.push(dedId);
        ledgerLineItems.push({
          id: dedId,
          transactionType: 'AUTHORIZED_DEDUCTION_DEBIT',
          category: 'AUTHORIZED_DEDUCTION',
          billItemType: 'DEDUCTION',
          direction: 'DEBIT',
          businessDate: dDate,
          referenceEntity: 'CUSTOMER_DEDUCTION',
          referenceId: dedId,
          amountPaise: amtPaise,
          amount: fromPaise(amtPaise),
          description: String(d.description || `Deduction: ${d.deduction_category}`),
          sourceTable: 'customer_deductions',
        });
      }
    } catch (err: any) {
      if (err?.code !== '42P01' && err?.code !== '42703') {
        throw err;
      }
    }

    // 6. Legacy customer_payments rows (SUCCESSFUL / RECONCILED only) without matching ledger payout debit
    try {
      const legacyPayRes = await db.query(
        `SELECT id, amount, paid_at, created_at, transaction_reference, payment_status
         FROM customer_payments
         WHERE customer_id = $1
           AND center_id = $2
           AND payment_status IN ('SUCCESSFUL', 'RECONCILED');`,
        [customerId, centerId]
      );
      for (const lp of legacyPayRes.rows) {
        const payId = String(lp.id);
        if (payoutRefIdsInLedger.has(payId)) continue;
        const pDate = resolveBusinessDateInDairyTz(lp.paid_at || lp.created_at, dairyTimezone);
        if (pDate < periodStart || pDate > periodEnd) continue;
        const amtPaise = parsePaiseStrict(lp.amount);
        settledPayoutsPaise += amtPaise;
        ledgerLineItems.push({
          id: payId,
          transactionType: 'PAYMENT_PAYOUT_DEBIT',
          category: 'SETTLED_PAYOUT',
          billItemType: 'SETTLED_PAYMENT',
          direction: 'DEBIT',
          businessDate: pDate,
          referenceEntity: 'CUSTOMER_PAYMENT',
          referenceId: payId,
          amountPaise: amtPaise,
          amount: fromPaise(amtPaise),
          description: `Settled Payout ref: ${lp.transaction_reference || payId}`,
          sourceTable: 'customer_payments',
        });
      }
    } catch (err: any) {
      if (err?.code !== '42P01' && err?.code !== '42703') {
        throw err;
      }
    }

    // 7. Pending active payout batch reservations (strictly separate from settled payouts!)
    let pendingPayoutReservationsPaise = 0;
    const sourcePendingPayoutIds: string[] = [];
    try {
      const statusPh = PENDING_PAYOUT_RESERVATION_STATUSES.map((_, idx) => `$${idx + 3}`).join(', ');
      const resvRes = await db.query(
        `SELECT id, amount, status
         FROM customer_payouts
         WHERE organization_id = $1
           AND customer_id = $2
           AND status IN (${statusPh});`,
        [organizationId, customerId, ...PENDING_PAYOUT_RESERVATION_STATUSES]
      );
      for (const p of resvRes.rows) {
        pendingPayoutReservationsPaise += parsePaiseStrict(p.amount);
        sourcePendingPayoutIds.push(String(p.id));
      }
    } catch (err: any) {
      if (err?.code !== '42P01' && err?.code !== '42703') {
        throw err;
      }
    }

    // 8. Canonical integer-paise reconciliation totals
    const feedNetDebitPaise =
      feedPurchaseDebitsPaise - feedRepaymentCreditsPaise - feedReturnCreditsPaise;
    const advanceInstallmentDebitsPaise =
      advanceInstallmentDebitsPostedPaise + advanceInstallmentDebitsPendingPaise;
    const otherAuthorizedDebitsPaise = deductionDebitsPaise + retailDairySaleDebitsPaise;
    const otherCreditsPaise =
      bonusCreditsPaise + otherAdjustmentCreditsPaise + advanceRecoveryCreditsPaise;
    const otherDebitsPaise =
      otherAdjustmentDebitsPaise + advanceRecoveryReversalsPaise + priorPeriodCollectionReversalsPaise;

    const totalCreditsPaise =
      milkCollectionCreditsPaise +
      feedRepaymentCreditsPaise +
      feedReturnCreditsPaise +
      otherCreditsPaise +
      payoutReversalsPaise;

    const totalDebitsPaise =
      feedPurchaseDebitsPaise +
      advanceInstallmentDebitsPaise +
      legacyAdvanceDebitsPaise +
      otherAuthorizedDebitsPaise +
      otherDebitsPaise;

    const closingBalancePaise =
      openingBalancePaise + totalCreditsPaise - totalDebitsPaise - settledPayoutsPaise;
    const netPayablePaise = Math.max(0, closingBalancePaise);
    const amountDueToDairyPaise = Math.max(0, -closingBalancePaise);
    const availableForNewBatchPaise = Math.max(0, closingBalancePaise - pendingPayoutReservationsPaise);

    // Note: if any reconciliation errors exist and strictMilkLedgerParity is enabled, caller can reject
    const cowTotalWeight = roundQty2(cowWeight);
    const buffaloTotalWeight = roundQty2(buffaloWeight);

    return {
      farmerId: customerId,
      dairyId: organizationId,
      centerId,
      dairyTimezone,
      periodStart,
      periodEnd,

      openingBalancePaise,
      milkCollectionCreditsPaise,
      milkCollectionLedgerCreditsPaise: effectiveLedgerMilkCreditsPaise,
      collectionVsLedgerDiffPaise,
      feedPurchaseDebitsPaise,
      feedRepaymentCreditsPaise,
      feedReturnCreditsPaise,
      feedNetDebitPaise,
      advanceInstallmentDebitsPostedPaise,
      advanceInstallmentDebitsPendingPaise,
      advanceInstallmentDebitsPaise,
      legacyAdvanceDebitsPaise,
      otherAuthorizedDebitsPaise,
      deductionDebitsPaise,
      bonusCreditsPaise,
      otherCreditsPaise,
      otherDebitsPaise,
      payoutReversalsPaise,
      settledPayoutsPaise,
      pendingPayoutReservationsPaise,
      totalCreditsPaise,
      totalDebitsPaise,
      closingBalancePaise,
      netPayablePaise,
      remainingDuePaise: netPayablePaise,
      amountDueToDairyPaise,
      availableForNewBatchPaise,

      openingBalance: fromPaise(openingBalancePaise),
      milkCollectionCredits: fromPaise(milkCollectionCreditsPaise),
      milkQuantity: roundQty2(cowTotalWeight + buffaloTotalWeight),
      milkQuantityLiters: roundQty2(milkQuantityLiters),
      collectionCount: cowCount + buffaloCount,
      cowWeight: cowTotalWeight,
      cowAmountPaise,
      cowAmount: fromPaise(cowAmountPaise),
      cowCount,
      buffaloWeight: buffaloTotalWeight,
      buffaloAmountPaise,
      buffaloAmount: fromPaise(buffaloAmountPaise),
      buffaloCount,
      feedPurchaseDebits: fromPaise(feedPurchaseDebitsPaise),
      feedRepaymentCredits: fromPaise(feedRepaymentCreditsPaise),
      feedReturnCredits: fromPaise(feedReturnCreditsPaise),
      feedNetDebit: fromPaise(feedNetDebitPaise),
      advanceInstallmentDebits: fromPaise(advanceInstallmentDebitsPaise),
      legacyAdvanceDebits: fromPaise(legacyAdvanceDebitsPaise),
      otherAuthorizedDebits: fromPaise(otherAuthorizedDebitsPaise),
      bonusCredits: fromPaise(bonusCreditsPaise),
      otherCredits: fromPaise(otherCreditsPaise),
      otherDebits: fromPaise(otherDebitsPaise),
      payoutReversals: fromPaise(payoutReversalsPaise),
      settledPayouts: fromPaise(settledPayoutsPaise),
      pendingPayoutReservations: fromPaise(pendingPayoutReservationsPaise),
      totalCredits: fromPaise(totalCreditsPaise),
      totalDebits: fromPaise(totalDebitsPaise),
      closingBalance: fromPaise(closingBalancePaise),
      netPayable: fromPaise(netPayablePaise),
      remainingDue: fromPaise(netPayablePaise),
      amountDueToDairy: fromPaise(amountDueToDairyPaise),
      availableForNewBatch: fromPaise(availableForNewBatchPaise),
      isNegativeBalance: closingBalancePaise < 0,

      milkCollections,
      ledgerLineItems,
      pendingDueInstallments,
      unbilledDeductionIds,
      sourceCollectionIds: milkCollections.map((c) => c.id),
      sourceLedgerTransactionIds,
      sourceInstallmentIds: pendingDueInstallments.map((i) => i.id),
      sourcePendingPayoutIds,
      warnings,
      reconciliationErrors,
    };
  }
}
