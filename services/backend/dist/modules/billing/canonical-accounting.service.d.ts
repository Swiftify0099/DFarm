export declare const ISO_DATE_ONLY_RE: RegExp;
export interface SqlQueryable {
    query(text: string, params?: any[]): Promise<{
        rows: any[];
    }>;
}
export type CanonicalDirection = 'CREDIT' | 'DEBIT';
export type CanonicalLedgerCategory = 'MILK_COLLECTION' | 'FEED_PURCHASE' | 'FEED_REPAYMENT' | 'FEED_RETURN' | 'LEGACY_ADVANCE' | 'ADVANCE_INSTALLMENT' | 'ADVANCE_RECOVERY_CREDIT' | 'ADVANCE_RECOVERY_REVERSAL' | 'AUTHORIZED_DEDUCTION' | 'RETAIL_DAIRY_SALE_DEBIT' | 'BONUS_INCENTIVE' | 'ADJUSTMENT_CREDIT' | 'ADJUSTMENT_DEBIT' | 'SETTLED_PAYOUT' | 'PAYOUT_REVERSAL' | 'COLLECTION_REVERSAL' | 'OPENING_BALANCE_ENTRY';
export interface CanonicalWhitelistSpec {
    direction: CanonicalDirection;
    category: CanonicalLedgerCategory;
    billItemType: 'MILK_COLLECTION' | 'FEED_PURCHASE' | 'FEED_REPAYMENT' | 'FEED_RETURN' | 'ADVANCE_RECOVERY' | 'DEDUCTION' | 'SETTLED_PAYMENT' | 'INCENTIVE_CREDIT' | 'LEDGER_ADJUSTMENT';
}
export declare const CANONICAL_LEDGER_TYPE_WHITELIST: Readonly<Record<string, CanonicalWhitelistSpec>>;
export declare const ELIGIBLE_COLLECTION_STATUSES: Set<string>;
export declare const PENDING_PAYOUT_RESERVATION_STATUSES: string[];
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
export declare function normalizeIsoDateOnly(value: unknown): string;
export declare function validateStrictBillingPeriodDates(periodStart: unknown, periodEnd: unknown): {
    periodStart: string;
    periodEnd: string;
};
export declare function sumPaise(values: Array<number | string | null | undefined>): number;
export declare function parsePaiseStrict(value: unknown): number;
/**
 * Deterministic check: resolves the authoritative Dairy IANA timezone from organizations table.
 */
export declare function resolveDairyTimezone(db: SqlQueryable, organizationId: string): Promise<string>;
/**
 * Resolves a timestamp into a YYYY-MM-DD business date inside the configured Dairy timezone.
 */
export declare function resolveBusinessDateInDairyTz(timestamp: unknown, dairyTimezone: string): string;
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
export declare class CanonicalFarmerAccountingService {
    /**
     * Computes the single authoritative financial breakdown for a farmer over an
     * inclusive [periodStart, periodEnd] range in the configured Dairy timezone.
     */
    static calculateForFarmer(db: SqlQueryable, params: CalculateFarmerAccountingParams): Promise<CanonicalFarmerAccountingResult>;
}
//# sourceMappingURL=canonical-accounting.service.d.ts.map