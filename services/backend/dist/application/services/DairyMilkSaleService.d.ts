import { DairyMilkSaleDTO, DairySalesRateConfigDTO } from '@dfarm/shared-types';
export declare class DairyMilkSaleService {
    getActiveSalesRates(organizationId: string, centerId?: string | null): Promise<DairySalesRateConfigDTO[]>;
    listAllSalesRates(organizationId: string): Promise<DairySalesRateConfigDTO[]>;
    upsertSalesRate(params: {
        organizationId: string;
        centerId?: string | null;
        milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
        ratePerLiter: number;
        pricingMode: 'FLAT_PER_LITER' | 'QUALITY_FORMULA';
        fatFactor?: number;
        snfFactor?: number;
        effectiveFrom?: string;
        actorId?: string;
    }): Promise<DairySalesRateConfigDTO>;
    computeSaleRateAndTotal(params: {
        config: DairySalesRateConfigDTO;
        quantityLiters: number;
        fatPercentage?: number | null;
        snfPercentage?: number | null;
    }): {
        appliedRatePerLiter: number;
        totalAmount: number;
    };
    recordSale(params: {
        organizationId: string;
        centerId?: string;
        sessionId?: string | null;
        cardUid: string;
        milkCategory: 'COW' | 'BUFFALO';
        quantityLiters: number;
        fatPercentage?: number | null;
        snfPercentage?: number | null;
        clrDensity?: number | null;
        appliedRatePerLiter?: number;
        totalAmount?: number;
        businessDate?: string;
        shift?: 'MORNING' | 'EVENING';
        deviceCapturedAt?: string;
        deviceId?: string;
        weightSource?: 'MACHINE' | 'MANUAL' | 'DERIVED';
        fatSource?: 'MACHINE' | 'MANUAL' | 'DERIVED';
        snfSource?: 'MACHINE' | 'MANUAL' | 'DERIVED';
        clrSource?: 'MACHINE' | 'MANUAL' | 'DERIVED';
        rawScaleFrame?: string | null;
        rawAnalyzerFrame?: string | null;
        clientSaleUuid?: string;
        idempotencyKey: string;
        actorId?: string;
        actorName?: string;
    }): Promise<{
        sale: DairyMilkSaleDTO;
        isIdempotentReplay: boolean;
    }>;
    listSales(params: {
        organizationId: string;
        centerId?: string;
        date?: string;
        cardUid?: string;
        limit?: number;
    }): Promise<DairyMilkSaleDTO[]>;
    getSalesSummary(params: {
        organizationId: string;
        centerId?: string;
        date?: string;
    }): Promise<{
        businessDate: string;
        saleCount: number;
        totalLiters: number;
        totalAmount: number;
        cowLiters: number;
        buffaloLiters: number;
    }>;
}
export declare const dairyMilkSaleService: DairyMilkSaleService;
//# sourceMappingURL=DairyMilkSaleService.d.ts.map