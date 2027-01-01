import type pg from 'pg';
import { BulkBuyerLedgerDTO, BulkBuyerType, BulkDispatchSettlementDTO, BulkDispatchStatusHistoryDTO, BulkMilkBuyerDTO, BulkMilkBuyerRateAgreementDTO, BulkMilkDispatchDTO, RetailCustomerOutstandingDTO, RetailMilkSaleDTO, RetailMilkSalePaymentDTO } from '@dfarm/shared-types';
export interface SalesActorContext {
    userId: string;
    role?: string | null;
    userRole?: string | null;
    actorType?: string | null;
    centerId?: string | null;
    centerIds?: string[];
}
export declare class RetailAndBulkMilkSalesService {
    private assertSalesActorInTx;
    private resolveDefaultCenterIdInTx;
    private lockOrCreateCustomerLedgerAccount;
    private appendDispatchHistory;
    listRetailSales(organizationId: string, filters: {
        centerId?: string;
        centerIds?: string[];
        businessDate?: string;
        fromDate?: string;
        toDate?: string;
        paymentMode?: string;
        paymentStatus?: string;
        status?: string;
        customerId?: string;
        walkInOnly?: boolean;
        limit?: number;
    }): Promise<RetailMilkSaleDTO[]>;
    getRetailSaleDetail(organizationId: string, saleId: string, actorInput?: string | SalesActorContext): Promise<RetailMilkSaleDTO>;
    getCustomerRetailOutstanding(organizationId: string, customerId: string): Promise<{
        summary: RetailCustomerOutstandingDTO;
        openSales: RetailMilkSaleDTO[];
    }>;
    getRetailDailySummary(organizationId: string, filters: {
        businessDate?: string;
        fromDate?: string;
        toDate?: string;
        centerId?: string;
    }): Promise<{
        totalSalesCount: number;
        cancelledSalesCount: number;
        totalSoldLiters: number;
        totalReturnedLiters: number;
        grossAmount: number;
        discountAmount: number;
        returnedAmount: number;
        netAmount: number;
        collectedAmount: number;
        creditOutstandingAmount: number;
        paymentModeTotals: {
            paymentMode: any;
            paymentCount: number;
            totalAmount: number;
        }[];
    }>;
    createRetailSaleInTx(tx: pg.PoolClient, organizationId: string, actorInput: string | SalesActorContext, input: {
        idempotencyKey: string;
        centerId?: string;
        customerId?: string | null;
        buyerName?: string;
        buyerPhone?: string | null;
        milkCategory?: 'COW' | 'BUFFALO' | 'MIXED';
        quantityLiters?: number;
        fatPercentage?: number | null;
        snfPercentage?: number | null;
        clrDensity?: number | null;
        ratePerLiter?: number;
        items?: Array<{
            milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
            quantityLiters: number;
            fatPercentage?: number | null;
            snfPercentage?: number | null;
            clrDensity?: number | null;
            ratePerLiter?: number;
            discountAmount?: number;
            notes?: string | null;
        }>;
        discountAmount?: number;
        paymentMode: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'CREDIT_LEDGER' | 'MIXED';
        paidAmount?: number;
        paymentAllocations?: Array<{
            paymentMode: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE';
            amount: number;
            paymentReference?: string | null;
        }>;
        paymentReference?: string | null;
        businessDate?: string;
        shift?: 'MORNING' | 'EVENING';
        notes?: string | null;
        correctedFromSaleId?: string | null;
        sourceTankId?: string | null;
        sourceBatchId?: string | null;
        stockBypassReason?: string | null;
    }): Promise<{
        sale: RetailMilkSaleDTO;
        isReplay: boolean;
    }>;
    createRetailSale(organizationId: string, actor: string | SalesActorContext, input: Parameters<RetailAndBulkMilkSalesService['createRetailSaleInTx']>[3]): Promise<{
        sale: RetailMilkSaleDTO;
        isReplay: boolean;
    }>;
    recordRetailSalePayment(organizationId: string, saleId: string, actorInput: string | SalesActorContext, input: {
        amount: number;
        paymentMode: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE';
        paymentReference?: string | null;
        paymentDate?: string;
        notes?: string | null;
        idempotencyKey: string;
    }): Promise<{
        sale: RetailMilkSaleDTO;
        payment: RetailMilkSalePaymentDTO;
        isReplay: boolean;
    }>;
    returnRetailSale(organizationId: string, saleId: string, actorInput: string | SalesActorContext, input: {
        returnQuantityLiters: number;
        saleItemId?: string | null;
        reason: string;
        refundMode: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'LEDGER_CREDIT';
        idempotencyKey: string;
    }): Promise<{
        sale: RetailMilkSaleDTO;
        returnRecord: any;
        isReplay: boolean;
    }>;
    private cancelRetailSaleInTx;
    cancelRetailSale(organizationId: string, saleId: string, actorInput: string | SalesActorContext, input: {
        reason: string;
        refundMode?: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'LEDGER_CREDIT';
        idempotencyKey: string;
    }): Promise<{
        sale: RetailMilkSaleDTO;
        isReplay: boolean;
    }>;
    correctRetailSale(organizationId: string, saleId: string, actorInput: string | SalesActorContext, input: {
        reason: string;
        refundMode?: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'LEDGER_CREDIT';
        idempotencyKey: string;
        replacementSale: Parameters<RetailAndBulkMilkSalesService['createRetailSaleInTx']>[3];
    }): Promise<{
        cancelledSale: RetailMilkSaleDTO;
        replacementSale: RetailMilkSaleDTO;
        isReplay: boolean;
    }>;
    private aggregateBuyerStats;
    listBulkBuyers(organizationId: string, filters?: {
        includeInactive?: boolean;
    }): Promise<BulkMilkBuyerDTO[]>;
    getBulkBuyerDetail(organizationId: string, buyerId: string): Promise<BulkMilkBuyerDTO>;
    getBulkBuyerLedger(organizationId: string, buyerId: string): Promise<BulkBuyerLedgerDTO>;
    createBulkBuyer(organizationId: string, actorInput: string | SalesActorContext, input: {
        buyerCode?: string;
        name: string;
        buyerType: BulkBuyerType;
        contactPerson?: string | null;
        phoneNumber?: string | null;
        email?: string | null;
        address?: string | null;
        gstNumber?: string | null;
        defaultCowRate?: number | null;
        defaultBuffaloRate?: number | null;
        defaultMixedRate?: number | null;
        creditLimitAmount?: number | null;
        paymentTermsDays?: number | null;
    }): Promise<BulkMilkBuyerDTO>;
    updateBulkBuyer(organizationId: string, buyerId: string, actorInput: string | SalesActorContext, input: {
        name?: string;
        buyerType?: BulkBuyerType;
        contactPerson?: string | null;
        phoneNumber?: string | null;
        email?: string | null;
        address?: string | null;
        gstNumber?: string | null;
        defaultCowRate?: number | null;
        defaultBuffaloRate?: number | null;
        defaultMixedRate?: number | null;
        creditLimitAmount?: number | null;
        paymentTermsDays?: number | null;
    }): Promise<BulkMilkBuyerDTO>;
    deactivateBulkBuyer(organizationId: string, buyerId: string, actorInput: string | SalesActorContext, input: {
        isActive?: boolean;
        reason: string;
    }): Promise<BulkMilkBuyerDTO>;
    listBulkBuyerRateAgreements(organizationId: string, buyerId: string): Promise<BulkMilkBuyerRateAgreementDTO[]>;
    addBulkBuyerRateAgreement(organizationId: string, buyerId: string, actorInput: string | SalesActorContext, input: {
        milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
        agreedRatePerLiter: number;
        effectiveFrom: string;
        effectiveTo?: string | null;
        agreementReference?: string | null;
        notes?: string | null;
        isActive?: boolean;
    }): Promise<BulkMilkBuyerRateAgreementDTO>;
    listBulkDispatches(organizationId: string, filters: {
        buyerId?: string;
        centerId?: string;
        centerIds?: string[];
        status?: string;
        fromDate?: string;
        toDate?: string;
        limit?: number;
    }): Promise<BulkMilkDispatchDTO[]>;
    getBulkDispatchSummary(organizationId: string, filters: {
        buyerId?: string;
        centerId?: string;
        centerIds?: string[];
        fromDate?: string;
        toDate?: string;
    }): Promise<{
        totalDispatches: number;
        draftCount: number;
        dispatchedPendingReceiptCount: number;
        acceptedPendingSettlementCount: number;
        settledCount: number;
        rejectedCount: number;
        cancelledCount: number;
        totalDispatchedLiters: number;
        totalAcceptedLiters: number;
        totalRejectedLiters: number;
        totalShortageLiters: number;
        totalNetReceivableAmount: number;
        totalSettledAmount: number;
        outstandingReceivableAmount: number;
    }>;
    getBulkDispatchDetail(organizationId: string, dispatchId: string, actorInput?: string | SalesActorContext): Promise<{
        dispatch: BulkMilkDispatchDTO;
        buyer: {
            id: any;
            name: any;
            buyerCode: any;
            buyerType: any;
            address: any;
            gstNumber: any;
        };
        settlements: BulkDispatchSettlementDTO[];
        statusHistory: BulkDispatchStatusHistoryDTO[];
    }>;
    createBulkDispatch(organizationId: string, actorInput: string | SalesActorContext, input: {
        idempotencyKey: string;
        centerId?: string;
        buyerId: string;
        dispatchDate?: string;
        dispatchTime?: string;
        shift?: 'MORNING' | 'EVENING' | null;
        milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
        dispatchedQuantityLiters: number;
        fatPercentage?: number | null;
        snfPercentage?: number | null;
        clrDensity?: number | null;
        ratePerLiter?: number;
        dispatchRateMode?: 'BUYER_AGREEMENT' | 'BUYER_DEFAULT' | 'MANUAL';
        agreementId?: string | null;
        status?: 'DRAFT' | 'DISPATCHED';
        tankerNumber?: string | null;
        driverName?: string | null;
        driverPhone?: string | null;
        sealNumber?: string | null;
        notes?: string | null;
        sourceTankId?: string | null;
        sourceBatchId?: string | null;
        stockBypassReason?: string | null;
    }): Promise<{
        dispatch: BulkMilkDispatchDTO;
        isReplay: boolean;
    }>;
    issueBulkDispatch(organizationId: string, dispatchId: string, actorInput: string | SalesActorContext): Promise<BulkMilkDispatchDTO>;
    recordBulkDispatchAcceptance(organizationId: string, dispatchId: string, actorInput: string | SalesActorContext, input: {
        acceptedQuantityLiters: number;
        rejectedQuantityLiters?: number;
        shortageLiters?: number;
        deductionAdjustmentAmount?: number;
        acceptedFatPercentage?: number | null;
        acceptedSnfPercentage?: number | null;
        acceptedClrDensity?: number | null;
        rejectionNotes?: string | null;
    }): Promise<BulkMilkDispatchDTO>;
    settleBulkDispatch(organizationId: string, dispatchId: string, actorInput: string | SalesActorContext, input: {
        amount: number;
        paymentChannel: 'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'CHEQUE' | 'UPI';
        paymentReference: string;
        settlementDate?: string;
        notes?: string | null;
        idempotencyKey: string;
    }): Promise<{
        dispatch: BulkMilkDispatchDTO;
        settlement: BulkDispatchSettlementDTO;
        isReplay: boolean;
    }>;
    cancelBulkDispatch(organizationId: string, dispatchId: string, actorInput: string | SalesActorContext, input: {
        reason: string;
        idempotencyKey?: string;
    }): Promise<{
        dispatch: BulkMilkDispatchDTO;
        isReplay: boolean;
    }>;
    reverseBulkDispatchSettlement(organizationId: string, dispatchId: string, settlementId: string, actorInput: string | SalesActorContext, input: {
        reason: string;
        idempotencyKey: string;
    }): Promise<{
        dispatch: BulkMilkDispatchDTO;
        settlement: BulkDispatchSettlementDTO;
        isReplay: boolean;
    }>;
}
export declare const retailAndBulkMilkSalesService: RetailAndBulkMilkSalesService;
//# sourceMappingURL=RetailAndBulkMilkSalesService.d.ts.map