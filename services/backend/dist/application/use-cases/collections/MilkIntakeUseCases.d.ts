import { ICustomerRepository, IShiftSessionRepository, ICollectionTransactionRepository, IRateChartRepository, ILedgerRepository, CustomerCollectionHistoryFilters } from '../../ports/index.js';
import { MilkCollectionTransaction, IdentificationMethod } from '../../../domain/entities/MilkCollectionTransaction.js';
import { MilkCategory } from '../../../domain/entities/Customer.js';
import type { MeasurementProvenanceDTO } from '@dfarm/shared-types';
export interface ProcessMilkIntakeDTO {
    sessionId?: string;
    sessionCode?: string;
    customerId: string;
    organizationId: string;
    milkCategory: MilkCategory;
    weightLiters: number;
    measurementUnit?: 'KG' | 'LITERS';
    fatPercentage: number;
    snfPercentage: number | null;
    clrDensity?: number | null;
    degreeValue?: number | null;
    temperatureC?: number | null;
    identificationMethod: IdentificationMethod;
    deviceId?: string;
    operatorId: string;
    operatorName: string;
    idempotencyKey?: string;
    deviceCapturedAt?: string;
    provenance?: MeasurementProvenanceDTO;
    now?: Date;
}
export declare class ProcessMilkIntakeUseCase {
    private readonly customerRepo;
    private readonly sessionRepo;
    private readonly transactionRepo;
    private readonly rateChartRepo;
    private readonly ledgerRepo;
    constructor(customerRepo: ICustomerRepository, sessionRepo: IShiftSessionRepository, transactionRepo: ICollectionTransactionRepository, rateChartRepo: IRateChartRepository, ledgerRepo: ILedgerRepository);
    execute(dto: ProcessMilkIntakeDTO): Promise<{
        transaction: MilkCollectionTransaction;
        receiptNumber: string;
        customerBalanceAfter: number;
        isIdempotentReplay: boolean;
    }>;
}
export declare class GetCustomerCollectionHistoryUseCase {
    private readonly transactionRepo;
    constructor(transactionRepo: ICollectionTransactionRepository);
    execute(customerId: string, limit?: number, offset?: number, organizationId?: string, filters?: CustomerCollectionHistoryFilters): Promise<{
        quantityLiters: number;
        ratePerLiter: number;
        animalType: "COW" | "BUFFALO";
        receiptNumber: string;
        collectionDate: string;
        deviceCapturedAt: string;
        serverReceivedAt: string;
        syncedAt: string;
        collectionTime: string;
        id: string;
        transactionCode: string;
        sessionId: string;
        dairyId: string;
        centerId: string;
        customerId: string;
        customerCode: string;
        customerName: string;
        timestamp: string;
        date: string;
        shift: "MORNING" | "EVENING";
        milkCategory: "COW" | "BUFFALO";
        weightLiters: number;
        measurementUnit?: "KG" | "LITERS";
        fatPercentage: number;
        snfPercentage: number | null;
        clrDensity?: number | null;
        temperatureC?: number | null;
        appliedRatePerLiter: number;
        rateChartVersion: number;
        rateChartVersionId?: string | null;
        axesMode?: "FAT_ONLY" | "FAT_SNF" | "FAT_SNF_DEGREE" | null;
        measurementConfigId?: string | null;
        measurementConfigVersion?: number | null;
        pricingRule?: string | null;
        appliedRateSnapshot?: Record<string, unknown> | null;
        totalAmount: number;
        identificationMethod: IdentificationMethod;
        syncStatus: import("../../../domain/entities/MilkCollectionTransaction.js").SyncStatus;
        deviceId: string;
        operatorName: string;
        idempotencyKey?: string;
        provenance?: MeasurementProvenanceDTO | null;
    }[]>;
}
export declare class GetMonthlyMilkSummaryUseCase {
    private readonly transactionRepo;
    constructor(transactionRepo: ICollectionTransactionRepository);
    execute(customerId: string, monthYear?: string, organizationId?: string): Promise<{
        monthYear: string;
        totalLiters: number;
        cowLiters: number;
        buffaloLiters: number;
        avgFat: number;
        avgSnf: number;
        totalAmount: number;
        transactionCount: number;
    }>;
}
//# sourceMappingURL=MilkIntakeUseCases.d.ts.map