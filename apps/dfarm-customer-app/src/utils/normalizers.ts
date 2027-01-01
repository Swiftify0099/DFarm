import { MilkCollectionRecord } from '../types/collection';
import { CustomerLedgerEntry } from '../types/ledger';
import { BillStatement } from '../types/bills';
import { formatLocalizedDate } from '../features/i18n/formatters';
import { translateMessage, useCustomerLanguageStore } from '../features/i18n/useCustomerLanguage';

export function normalizeMilkCollectionRecord(raw: any): MilkCollectionRecord {
  if (!raw) return raw;

  const rawQty = raw.quantityLiters ?? raw.weightLiters ?? raw.netWeight ?? raw.liters ?? 0;
  const rawRate = raw.ratePerLiter ?? raw.appliedRatePerLiter ?? raw.rate ?? 0;
  const rawTotal = raw.totalAmount ?? raw.amount ?? Number(rawQty) * Number(rawRate);
  const rawAnimal = String(raw.animalType || raw.milkCategory || 'COW').toUpperCase();
  const animalType: 'COW' | 'BUFFALO' = rawAnimal === 'BUFFALO' ? 'BUFFALO' : 'COW';
  const rawShift = String(raw.shift || raw.shiftType || 'MORNING').toUpperCase();
  const shift: 'MORNING' | 'EVENING' = rawShift === 'EVENING' ? 'EVENING' : 'MORNING';

  const rawDate =
    raw.collectionDate ||
    raw.date ||
    (raw.timestamp ? String(raw.timestamp).split('T')[0] : '') ||
    new Date().toISOString().split('T')[0];
  let rawTime = raw.collectionTime || '';
  if (!rawTime && raw.timestamp && String(raw.timestamp).includes('T')) {
    rawTime = String(raw.timestamp).split('T')[1].substring(0, 5);
  }

  const rawSnfCandidate = raw.snfPercentage ?? raw.snf ?? raw.snf_percentage;
  const parsedSnf =
    rawSnfCandidate != null &&
    rawSnfCandidate !== '' &&
    Number.isFinite(Number(rawSnfCandidate)) &&
    Number(rawSnfCandidate) > 0
      ? Number(rawSnfCandidate)
      : null;

  const rawClrCandidate =
    raw.lactometerReading ??
    raw.clrDensity ??
    raw.clr_density ??
    raw.degreeValue ??
    raw.degreeClr;
  const parsedClr =
    rawClrCandidate != null &&
    rawClrCandidate !== '' &&
    Number.isFinite(Number(rawClrCandidate)) &&
    Number(rawClrCandidate) > 0
      ? Number(rawClrCandidate)
      : undefined;

  const rawUnit = String(raw.measurementUnit || raw.measurement_unit || 'LITERS').toUpperCase();
  const measurementUnit: 'KG' | 'LITERS' = rawUnit === 'KG' ? 'KG' : 'LITERS';

  const rawChartVersion =
    raw.rateChartVersion ??
    raw.rate_chart_version ??
    raw.appliedRateSnapshot?.rateChartVersion;
  const parsedChartVersion =
    rawChartVersion != null && Number.isFinite(Number(rawChartVersion))
      ? Number(rawChartVersion)
      : null;

  const rawAxes = raw.axesMode ?? raw.appliedRateSnapshot?.axesMode ?? null;
  const parsedAxes =
    rawAxes === 'FAT_ONLY' || rawAxes === 'FAT_SNF' || rawAxes === 'FAT_SNF_DEGREE'
      ? rawAxes
      : null;

  return {
    id: String(raw.id || ''),
    receiptNumber: String(
      raw.receiptNumber ||
        raw.transactionCode ||
        raw.transactionId ||
        (raw.id ? `REC-${String(raw.id).substring(0, 8).toUpperCase()}` : 'REC-PENDING')
    ),
    shift,
    collectionDate: String(rawDate),
    collectionTime: String(rawTime || (shift === 'MORNING' ? '07:00' : '18:00')),
    animalType,
    quantityLiters: Number(rawQty) || 0,
    measurementUnit,
    fatPercentage: Number(raw.fatPercentage ?? raw.fat ?? 0) || 0,
    snfPercentage: parsedSnf,
    lactometerReading: parsedClr,
    ratePerLiter: Number(rawRate) || 0,
    totalAmount: Number(rawTotal) || 0,
    rateChartVersion: parsedChartVersion,
    axesMode: parsedAxes,
    operatorName: String(raw.operatorName || 'Collection Center'),
    operatorId: String(raw.operatorId || raw.deviceId || 'OP-01'),
    verifiedBiometrically: Boolean(
      raw.verifiedBiometrically ?? (raw.identificationMethod === 'FACE_YUNET_SFACE')
    ),
  };
}

export function normalizeLedgerEntry(raw: any): CustomerLedgerEntry {
  if (!raw) return raw;
  const isCredit =
    raw.type === 'MILK_CREDIT' ||
    raw.direction === 'CREDIT' ||
    raw.transactionType === 'MILK_COLLECTION' ||
    raw.transactionType === 'MILK_COLLECTION_CREDIT' ||
    Number(raw.creditAmount) > 0;
  const amount = Math.abs(Number(raw.amount ?? 0));
  const creditAmount = Number(raw.creditAmount ?? (isCredit ? amount : 0));
  const debitAmount = Number(raw.debitAmount ?? (!isCredit ? amount : 0));
  const runningBalance = Number(raw.runningBalance ?? raw.balanceAfter ?? 0);

  const sourceRef = String(raw.sourceModule || raw.source || raw.referenceType || '').toUpperCase();
  const rawTxnType = String(raw.transactionType || '').toUpperCase();

  let type: CustomerLedgerEntry['type'] = 'ADJUSTMENT';
  if (
    rawTxnType === 'PAYMENT_PAYOUT_DEBIT' ||
    rawTxnType === 'PAYOUT_SETTLEMENT_DEBIT' ||
    rawTxnType === 'PAYOUT' ||
    rawTxnType === 'BANK_TRANSFER' ||
    sourceRef === 'CUSTOMER_PAYMENT' ||
    sourceRef === 'CUSTOMER_PAYOUT' ||
    sourceRef === 'PAYMENT_BATCH' ||
    raw.type === 'BANK_PAYOUT'
  ) {
    type = 'BANK_PAYOUT';
  } else if (
    rawTxnType === 'DAIRY_MILK_SALE_DEBIT' ||
    sourceRef === 'DAIRY_MILK_SALE' ||
    raw.type === 'DAIRY_MILK_DEBIT'
  ) {
    type = 'DAIRY_MILK_DEBIT';
  } else if (
    rawTxnType === 'FEED_RETURN_CREDIT' ||
    rawTxnType === 'FEED_REPAYMENT_CREDIT' ||
    sourceRef === 'FEED_RETURN' ||
    sourceRef === 'FEED_REPAYMENT' ||
    raw.type === 'FEED_RETURN_CREDIT'
  ) {
    type = 'FEED_RETURN_CREDIT';
  } else if (
    rawTxnType === 'ADVANCE_DEBIT' ||
    rawTxnType === 'CUSTOMER_ADVANCE_DEBIT' ||
    rawTxnType === 'ADVANCE_INSTALLMENT_DEBIT' ||
    sourceRef === 'CUSTOMER_ADVANCE' ||
    sourceRef === 'ADVANCE_INSTALLMENT' ||
    raw.type === 'CASH_ADVANCE_DEBIT'
  ) {
    type = 'CASH_ADVANCE_DEBIT';
  } else if (
    sourceRef === 'MANUAL_ADJUSTMENT' ||
    sourceRef === 'CUSTOMER_DEDUCTION' ||
    sourceRef === 'ADVANCE_RECOVERY' ||
    sourceRef === 'OPENING_BALANCE' ||
    rawTxnType.includes('ADJUSTMENT') ||
    rawTxnType.includes('DEDUCTION') ||
    rawTxnType === 'COLLECTION_REVERSAL_DEBIT' ||
    rawTxnType === 'ADVANCE_RECOVERY_CREDIT' ||
    rawTxnType === 'ADVANCE_RECOVERY_REVERSAL_DEBIT' ||
    rawTxnType === 'PAYOUT_REVERSAL_CREDIT' ||
    rawTxnType === 'BILL_REVERSAL_CREDIT' ||
    rawTxnType === 'BILL_REVERSAL_DEBIT' ||
    rawTxnType === 'OPENING_BALANCE_CREDIT' ||
    rawTxnType === 'OPENING_BALANCE_DEBIT' ||
    rawTxnType === 'CUSTOMER_INCENTIVE_CREDIT' ||
    rawTxnType === 'ANNUAL_BONUS_CREDIT' ||
    rawTxnType === 'ANNUAL_BONUS_REVERSAL_DEBIT' ||
    rawTxnType === 'RETAIL_MILK_RETURN_CREDIT' ||
    rawTxnType === 'RETAIL_MILK_PAYMENT_CREDIT' ||
    rawTxnType === 'RETAIL_MILK_SALE_REVERSAL_CREDIT' ||
    rawTxnType === 'CUSTOMER_RECEIPT_CREDIT' ||
    raw.type === 'ADJUSTMENT'
  ) {
    type = 'ADJUSTMENT';
  } else if (rawTxnType === 'MILK_COLLECTION' || rawTxnType === 'MILK_COLLECTION_CREDIT' || raw.type === 'MILK_CREDIT') {
    type = 'MILK_CREDIT';
  } else if (
    rawTxnType === 'FEED_PURCHASE' ||
    rawTxnType === 'FEED_PURCHASE_DEBIT' ||
    sourceRef === 'FEED_SALE' ||
    sourceRef === 'FEED_PURCHASE' ||
    raw.type === 'FEED_DEBIT'
  ) {
    type = 'FEED_DEBIT';
  } else if (
    raw.type &&
    [
      'MILK_CREDIT',
      'FEED_DEBIT',
      'FEED_RETURN_CREDIT',
      'CASH_ADVANCE_DEBIT',
      'BANK_PAYOUT',
      'DAIRY_MILK_DEBIT',
      'ADJUSTMENT',
    ].includes(raw.type)
  ) {
    type = raw.type;
  }

  const activeLocale = useCustomerLanguageStore.getState().locale;
  return {
    id: String(raw.id || ''),
    transactionDate: String(raw.transactionDate || raw.createdAt || new Date().toISOString()),
    type,
    description: String(
      raw.description ||
        (isCredit
          ? translateMessage('farmerLedgerMilkCreditItem', activeLocale)
          : translateMessage('farmerLedgerDeductionPaymentDesc', activeLocale))
    ),
    creditAmount,
    debitAmount,
    runningBalance,
    referenceId: raw.referenceId ? String(raw.referenceId) : undefined,
  };
}

export function normalizeBillStatement(raw: any): BillStatement {
  if (!raw) return raw;

  const openingBalance = Number(raw.openingBalance ?? raw.opening_balance ?? 0);
  const grossMilkAmount = Number(
    raw.grossMilkAmount ?? raw.grossAmount ?? raw.gross_milk_amount ?? 0
  );
  const feedPurchasesDebit = Number(
    raw.feedPurchasesDebit ?? raw.feed_purchases_debit ?? raw.feedDeductions ?? 0
  );
  const feedRepaymentCredits = Number(
    raw.feedRepaymentCredits ?? raw.feed_repayment_credits ?? 0
  );
  const feedReturnCredits = Number(
    raw.feedReturnCredits ?? raw.feed_return_credits ?? 0
  );
  const feedNetDebit = Number(
    raw.feedNetDebit ??
      raw.feed_net_debit ??
      Math.round((feedPurchasesDebit - feedRepaymentCredits - feedReturnCredits) * 100) / 100
  );
  const feedDeductions = Number(
    raw.feedNetDebit ??
      raw.feed_net_debit ??
      (raw.feedRepaymentCredits !== undefined || raw.feedReturnCredits !== undefined
        ? feedNetDebit
        : raw.feedDeductions ?? raw.feed_purchases_debit ?? 0)
  );
  const advanceInstallmentDebit = Number(
    raw.advanceInstallmentDebit ?? raw.advance_installment_debit ?? 0
  );
  const otherDeductions = Number(
    raw.otherDeductions ??
      raw.other_debits_amount ??
      (raw.advances_debit !== undefined ||
      raw.advance_installment_debit !== undefined ||
      raw.deductions_debit !== undefined
        ? Number(raw.advances_debit ?? 0) +
          Number(raw.advance_installment_debit ?? 0) +
          Number(raw.deductions_debit ?? 0)
        : raw.feedDeductions === undefined &&
          raw.feed_purchases_debit === undefined &&
          raw.deductionsAmount !== undefined
        ? raw.deductionsAmount
        : 0)
  );
  const settledPayoutsAmount = Number(
    raw.settledPayoutsAmount ?? raw.settled_payouts_amount ?? 0
  );
  const pendingPayoutReservations = Number(
    raw.pendingPayoutReservations ?? raw.pending_payout_reservations ?? 0
  );
  const closingBalance = Number(
    raw.closingBalance ??
      raw.closing_balance ??
      (openingBalance + grossMilkAmount - feedDeductions - otherDeductions - settledPayoutsAmount)
  );
  const netPayableAmount = Number(
    raw.netPayableAmount ??
      raw.net_payable_amount ??
      Math.max(0, closingBalance)
  );
  const amountDueToDairy = Number(
    raw.amountDueToDairy ?? raw.amount_due_to_dairy ?? Math.max(0, -closingBalance)
  );
  const isNegativeBalance = Boolean(
    raw.isNegativeBalance ?? raw.is_negative_balance ?? closingBalance < 0
  );
  const amountPaid = Number(raw.amountPaid ?? raw.amount_paid ?? 0);
  const remainingPayable = Number(
    raw.remainingPayable ??
      raw.remaining_payable ??
      Math.max(0, netPayableAmount - amountPaid)
  );
  const totalLiters = Number(raw.totalLiters ?? raw.total_milk_weight ?? 0);

  const rawPaymentStatus = String(
    raw.paymentStatus ||
      raw.payment_status ||
      (netPayableAmount <= 0
        ? 'PAID'
        : amountPaid >= netPayableAmount
        ? 'PAID'
        : amountPaid > 0
        ? 'PARTIALLY_PAID'
        : 'UNPAID')
  ).toUpperCase();
  const paymentStatus: BillStatement['paymentStatus'] =
    rawPaymentStatus === 'PAID'
      ? 'PAID'
      : rawPaymentStatus === 'PARTIALLY_PAID'
      ? 'PARTIALLY_PAID'
      : 'UNPAID';
  const billStatus = String(raw.billStatus || raw.bill_status || raw.status || 'GENERATED').toUpperCase();

  let status: BillStatement['status'] = 'PENDING';
  const rawStatus = String(raw.status || billStatus || 'PENDING').toUpperCase();
  if (paymentStatus === 'PAID' || rawStatus === 'DISBURSED' || rawStatus === 'PAID' || rawStatus === 'SETTLED') {
    status = 'DISBURSED';
  } else if (paymentStatus === 'PARTIALLY_PAID' || rawStatus === 'PARTIALLY_PAID') {
    status = 'PARTIALLY_PAID';
  } else if (rawStatus === 'CANCELLED') {
    status = 'CANCELLED';
  } else if (rawStatus === 'APPROVED' || rawStatus === 'FINALIZED') {
    status = 'APPROVED';
  } else if (rawStatus === 'GENERATED') {
    status = 'GENERATED';
  }

  const cycleStartDate = String(
    raw.cycleStartDate ||
      raw.periodStart ||
      raw.billing_period_start ||
      new Date().toISOString().split('T')[0]
  );
  const cycleEndDate = String(
    raw.cycleEndDate ||
      raw.periodEnd ||
      raw.billing_period_end ||
      new Date().toISOString().split('T')[0]
  );

  const items = Array.isArray(raw.items)
    ? raw.items.map((it: any) => ({
        id: String(it.id || ''),
        itemType: String(it.itemType || it.item_type || 'MILK_COLLECTION'),
        itemDate: String(it.itemDate || it.item_date || cycleStartDate),
        shiftType: it.shiftType ?? it.shift_type ?? null,
        milkCategory: it.milkCategory ?? it.milk_category ?? null,
        quantity: Number(it.quantity ?? 0),
        measurementUnit: String(it.measurementUnit || it.measurement_unit || 'KG'),
        fatPercentage: it.fatPercentage != null ? Number(it.fatPercentage) : null,
        snfPercentage: it.snfPercentage != null ? Number(it.snfPercentage) : null,
        clrDensity:
          it.clrDensity != null
            ? Number(it.clrDensity)
            : it.clr_density != null
            ? Number(it.clr_density)
            : null,
        ratePerUnit: it.ratePerUnit != null ? Number(it.ratePerUnit) : null,
        amount: Number(it.amount ?? 0),
        direction: String(it.direction || 'CREDIT').toUpperCase() === 'DEBIT' ? ('DEBIT' as const) : ('CREDIT' as const),
        description: it.description ?? null,
      }))
    : undefined;

  return {
    billId: String(raw.billId || raw.id || ''),
    billNumber: String(
      raw.billNumber || raw.bill_number || `DFB-${String(raw.id || '').substring(0, 8)}`
    ),
    cycleStartDate,
    cycleEndDate,
    cycleLabel: String(raw.cycleLabel || `Cycle (${cycleStartDate} - ${cycleEndDate})`),
    openingBalance,
    totalLiters,
    grossMilkAmount,
    feedPurchasesDebit,
    feedRepaymentCredits,
    feedReturnCredits,
    feedNetDebit,
    feedDeductions,
    advanceInstallmentDebit,
    otherDeductions,
    settledPayoutsAmount,
    pendingPayoutReservations,
    closingBalance,
    netPayableAmount,
    amountDueToDairy,
    isNegativeBalance,
    amountPaid,
    remainingPayable,
    billStatus,
    paymentStatus,
    status,
    disbursedDate:
      raw.disbursedDate ||
      (raw.paidAt
        ? formatLocalizedDate(raw.paidAt, useCustomerLanguageStore.getState().locale)
        : undefined),
    paymentMode: raw.paymentMode || 'Direct Bank Transfer',
    utrNumber: raw.utrNumber || raw.lastPaymentReference || undefined,
    lastPaymentReference: raw.lastPaymentReference || raw.last_payment_reference || undefined,
    pdfUrl: raw.pdfUrl,
    items,
  };
}
