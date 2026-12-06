import { ILedgerRepository } from '../../ports/index.js';
export declare class GetCustomerKhataSummaryUseCase {
    private readonly ledgerRepo;
    constructor(ledgerRepo: ILedgerRepository);
    execute(customerId: string, organizationId?: string): Promise<{
        customerId: string;
        currentBalance: number;
        totalMilkEarnings: number;
        totalDeductions: number;
        totalFeedDebits: number;
        totalOtherDeductions: number;
        totalAdvances: number;
        totalPayouts: number;
        totalDairyMilkDebits: number;
        lastUpdated: string;
    }>;
}
export declare class GetCustomerLedgerEntriesUseCase {
    private readonly ledgerRepo;
    constructor(ledgerRepo: ILedgerRepository);
    execute(customerId: string, limit?: number, offset?: number, organizationId?: string): Promise<import("../../../domain/entities/CustomerLedgerAccount.js").LedgerEntry[]>;
}
export declare class GetCustomerBillsUseCase {
    execute(customerId: string, limit?: number, organizationId?: string): Promise<{
        id: any;
        billId: any;
        billNumber: any;
        cycleStartDate: any;
        cycleEndDate: any;
        periodStart: any;
        periodEnd: any;
        cycleLabel: string;
        totalLiters: number;
        grossAmount: number;
        grossMilkAmount: number;
        deductionsAmount: number;
        feedDeductions: number;
        otherDeductions: number;
        advancesDeduction: number;
        settledPayoutsAmount: number;
        netPayableAmount: number;
        amountPaid: number;
        remainingPayable: number;
        billStatus: string;
        paymentStatus: string;
        status: string;
        paidAt: any;
        lastPaymentReference: any;
        disbursedDate: string | undefined;
        items: any[];
    }[]>;
}
//# sourceMappingURL=CustomerLedgerUseCases.d.ts.map