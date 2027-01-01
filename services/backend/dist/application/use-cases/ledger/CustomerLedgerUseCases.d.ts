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
        openingBalance: number;
        totalLiters: number;
        grossAmount: number;
        grossMilkAmount: number;
        totalCredits: number;
        deductionsAmount: number;
        feedPurchasesDebit: number;
        feedRepaymentCredits: number;
        feedReturnCredits: number;
        feedNetDebit: number;
        feedDeductions: number;
        otherDeductions: number;
        advancesDeduction: number;
        advanceInstallmentDebit: number;
        bonusCreditsAmount: number;
        otherCreditsAmount: number;
        otherDebitsAmount: number;
        settledPayoutsAmount: number;
        pendingPayoutReservations: number;
        closingBalance: number;
        netPayableAmount: number;
        amountDueToDairy: number;
        isNegativeBalance: boolean;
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