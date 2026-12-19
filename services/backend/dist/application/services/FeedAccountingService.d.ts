export interface TxQueryClient {
    query: (sql: string, params?: any[]) => Promise<{
        rows: any[];
    }>;
}
export declare function round2(value: number): number;
export declare function round4(value: number): number;
export declare function normalizePaymentChannel(mode: string): 'CASH' | 'ONLINE' | 'BANK';
export declare function normalizeSupplierPaymentMode(mode: string): 'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE';
export declare function postFeedCashLedgerEntry(tx: TxQueryClient, params: {
    id?: string;
    organizationId: string;
    centerId?: string | null;
    entryType: 'CASH_SALE_RECEIPT' | 'ONLINE_SALE_RECEIPT' | 'CUSTOMER_FEED_REPAYMENT' | 'SUPPLIER_PURCHASE_PAYMENT' | 'SUPPLIER_PAYMENT' | 'CUSTOMER_CASH_REFUND' | 'OPENING_FLOAT' | 'EXPENSE' | 'BANK_DEPOSIT' | 'REVERSAL';
    paymentChannel: 'CASH' | 'ONLINE' | 'BANK';
    direction: 'INFLOW' | 'OUTFLOW';
    amount: number;
    referenceEntity: string;
    referenceId?: string | null;
    customerId?: string | null;
    supplierId?: string | null;
    paymentReference?: string | null;
    description: string;
    idempotencyKey: string;
    actorId: string;
}): Promise<{
    id: string;
    runningBalance: number;
}>;
/**
 * Recomputes organization-wide Weighted Average Cost (WAC) immediately BEFORE inserting/adding new inward stock,
 * updating feed_products.weighted_avg_cost and feed_products.cost_basis_known = TRUE.
 */
export declare function updateProductWacOnReceipt(tx: TxQueryClient, params: {
    organizationId: string;
    productId: string;
    incomingQty: number;
    incomingUnitCost: number;
}): Promise<{
    previousStock: number;
    previousWac: number;
    newWac: number;
}>;
export declare function computeFeedFinancialSummary(client: TxQueryClient, params: {
    organizationId: string;
    centerId?: string | null;
    centerIds?: string[];
    fromDate?: string | null;
    toDate?: string | null;
}): Promise<{
    totalProducts: number;
    totalStockUnits: number;
    lowStockProductsCount: number;
    unknownCostProductsCount: number;
    totalWastageUnits: number;
    totalWastageCost: number;
    unknownWastageCostCount: number;
    totalInventoryValueAtCost: number;
    totalInventoryRetailValue: number;
    expectedProfitOnCurrentStock: number;
    purchaseCount: number;
    totalPurchasesAmount: number;
    totalPurchaseTax: number;
    totalPurchaseDiscount: number;
    totalSupplierPaid: number;
    supplierPayableOutstanding: number;
    salesCount: number;
    grossSalesRevenue: number;
    totalReturnsAmount: number;
    netSalesRevenue: number;
    cashSalesRevenue: number;
    onlineSalesRevenue: number;
    ledgerDebitSalesRevenue: number;
    totalCogs: number;
    grossProfit: number;
    grossMarginPercent: number;
    costBasisComplete: boolean;
    feedCashInHandBalance: number;
    feedOnlineBankBalance: number;
    feedTreasuryTotalInflow: number;
    feedTreasuryTotalOutflow: number;
    feedTreasuryNetBalance: number;
    customerFeedReceivablesGross: number;
    customerFeedCreditsDirect: number;
    customerFeedOutstandingNet: number;
}>;
//# sourceMappingURL=FeedAccountingService.d.ts.map