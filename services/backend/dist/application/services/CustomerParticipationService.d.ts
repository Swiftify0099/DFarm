import type { CustomerParticipationSummaryDTO } from '@dfarm/shared-types';
export interface ParticipationQueryClient {
    query: (sql: string, params?: any[]) => Promise<{
        rows: any[];
    }>;
}
export interface ParticipationFilterOptions {
    organizationId: string;
    centerId?: string | null;
    allowedCenterIds?: string[];
    businessDate?: string;
    fromDate?: string;
    toDate?: string;
    shift?: string;
    milkCategory?: string;
    transactionStatus?: string;
    includeCustomers?: boolean;
}
export declare function maskCustomerMobile(mobile?: string | null): string;
export declare function normalizeShiftFilter(raw?: string | null): 'MORNING' | 'EVENING' | 'ALL';
export declare function normalizeMilkCategoryFilter(raw?: string | null): 'COW' | 'BUFFALO' | 'ALL';
export declare function buildStatusPredicate(columnExpr: string, transactionStatus?: string | null): {
    clause: string;
    paramValue?: string;
};
export declare class CustomerParticipationService {
    getSummary(tenantDb: ParticipationQueryClient, options: ParticipationFilterOptions): Promise<CustomerParticipationSummaryDTO>;
}
export declare const customerParticipationService: CustomerParticipationService;
//# sourceMappingURL=CustomerParticipationService.d.ts.map