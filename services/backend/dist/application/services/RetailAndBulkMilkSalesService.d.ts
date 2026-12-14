import { BulkBuyerType, BulkMilkBuyerDTO, BulkMilkDispatchDTO, RetailMilkSaleDTO } from '@dfarm/shared-types';
export declare class RetailAndBulkMilkSalesService {
    private resolveDefaultCenterId;
    listRetailSales(organizationId: string, filters: {
        centerId?: string;
        businessDate?: string;
        paymentMode?: string;
        customerId?: string;
        limit?: number;
    }): Promise<RetailMilkSaleDTO[]>;
    createRetailSale(organizationId: string, actor: {
        userId: string;
        centerId?: string | null;
    }, input: {
        idempotencyKey: string;
        centerId?: string;
        customerId?: string | null;
        buyerName?: string;
        buyerPhone?: string | null;
        milkCategory: 'COW' | 'BUFFALO';
        quantityLiters: number;
        fatPercentage?: number | null;
        snfPercentage?: number | null;
        clrDensity?: number | null;
        ratePerLiter?: number;
        paymentMode: 'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'CREDIT_LEDGER';
        paymentReference?: string | null;
        businessDate?: string;
        shift?: 'MORNING' | 'EVENING';
        notes?: string | null;
    }): Promise<{
        sale: RetailMilkSaleDTO;
        isReplay: boolean;
    }>;
    returnRetailSale(organizationId: string, saleId: string, actor: {
        userId: string;
    }, input: {
        returnQuantityLiters: number;
        reason: string;
        refundMode: 'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'LEDGER_CREDIT';
        idempotencyKey: string;
    }): Promise<{
        sale: RetailMilkSaleDTO;
        returnRecord: any;
        isReplay: boolean;
    }>;
    listBulkBuyers(organizationId: string): Promise<BulkMilkBuyerDTO[]>;
    createBulkBuyer(organizationId: string, actorId: string, input: {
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
    }): Promise<BulkMilkBuyerDTO>;
    listBulkDispatches(organizationId: string, filters: {
        buyerId?: string;
        status?: string;
        fromDate?: string;
        toDate?: string;
        limit?: number;
    }): Promise<BulkMilkDispatchDTO[]>;
    getBulkDispatchDetail(organizationId: string, dispatchId: string): Promise<{
        dispatch: BulkMilkDispatchDTO;
        buyer: {
            id: any;
            name: any;
            buyerCode: any;
            buyerType: any;
            address: any;
            gstNumber: any;
        };
        settlements: any[];
    }>;
    createBulkDispatch(organizationId: string, actor: {
        userId: string;
        centerId?: string | null;
    }, input: {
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
        ratePerLiter: number;
        tankerNumber?: string | null;
        driverName?: string | null;
        driverPhone?: string | null;
        sealNumber?: string | null;
        notes?: string | null;
    }): Promise<{
        dispatch: BulkMilkDispatchDTO;
        isReplay: boolean;
    }>;
    recordBulkDispatchAcceptance(organizationId: string, dispatchId: string, actorId: string, input: {
        acceptedQuantityLiters: number;
        rejectedQuantityLiters: number;
        deductionAdjustmentAmount: number;
        acceptedFatPercentage?: number | null;
        acceptedSnfPercentage?: number | null;
        rejectionNotes?: string | null;
    }): Promise<BulkMilkDispatchDTO>;
    settleBulkDispatch(organizationId: string, dispatchId: string, actorId: string, input: {
        amount: number;
        paymentChannel: 'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'CHEQUE' | 'UPI';
        paymentReference: string;
        settlementDate?: string;
        notes?: string | null;
        idempotencyKey: string;
    }): Promise<{
        dispatch: BulkMilkDispatchDTO;
        settlement: any;
        isReplay: boolean;
    }>;
}
export declare const retailAndBulkMilkSalesService: RetailAndBulkMilkSalesService;
//# sourceMappingURL=RetailAndBulkMilkSalesService.d.ts.map