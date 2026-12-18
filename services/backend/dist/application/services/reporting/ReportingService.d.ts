import type { Request } from 'express';
import { type IDatabaseClient } from '../../../infrastructure/database/TenantDatabaseManager.js';
import { type ResolvedCenterScope } from '../../../presentation/middleware/centerScope.js';
import { type ReportLocale } from './ReportLocalization.js';
import type { CanonicalReportDocument } from './ReportTypes.js';
export interface ReportRequestContext {
    organizationId: string;
    tenantDb: IDatabaseClient;
    centerScope: ResolvedCenterScope;
    dairyName: string;
    centerLabel: string;
    locale: ReportLocale;
    fromDate: string | null;
    toDate: string | null;
    periodLabel: string;
    generatedAtIso: string;
}
export declare function resolveReportContext(req: Request, requiredOrgPermissions: readonly string[], requiredCenterPermissions: readonly string[], options?: {
    requireOrganizationWide?: boolean;
    defaultDays?: number;
}): Promise<ReportRequestContext>;
export declare function buildShiftSummaryReport(ctx: ReportRequestContext, shiftFilter?: string): Promise<{
    reportType: string;
    summary: {
        totalKg: number;
        totalLiters: number;
        unknownUnitCount: number;
        totalAmount: number;
        collectionCount: number;
        openSessions: number;
        closedSessions: number;
    };
    data: {
        shifts: {
            shift: "MORNING" | "EVENING";
            shiftLabel: string;
            collectionCount: number;
            distinctFarmers: number;
            totalKg: number;
            totalLiters: number;
            unknownUnitCount: number;
            unknownUnitQty: number;
            cowKg: number;
            cowLiters: number;
            buffaloKg: number;
            buffaloLiters: number;
            weightedAvgFat: number | null;
            weightedAvgSnf: number | null;
            weightedAvgClr: number | null;
            totalAmount: number;
        }[];
        sessions: any[];
    };
    document: CanonicalReportDocument;
}>;
export declare function buildPeriodCollectionReport(ctx: ReportRequestContext, granularity: 'daily' | 'monthly' | 'yearly'): Promise<{
    reportType: string;
    granularity: "daily" | "monthly" | "yearly";
    summary: {
        totalKg: number;
        totalLiters: number;
        totalAmount: number;
        totalCount: number;
    };
    data: {
        period: string;
        collectionCount: number;
        distinctFarmers: number;
        totalLiters: number;
        totalKg: number;
        cowLiters: number;
        buffaloLiters: number;
        cowKg: number;
        buffaloKg: number;
        avgFat: number | null;
        avgSnf: number | null;
        unknownUnitCount: number;
        totalAmount: number;
    }[];
    document: CanonicalReportDocument;
}>;
export declare function buildCenterPerformanceReport(ctx: ReportRequestContext): Promise<{
    reportType: string;
    summary: {
        centerCount: number;
        totalKg: number;
        totalLiters: number;
        totalAmount: number;
        collectionCount: number;
    };
    data: {
        centerId: any;
        centerName: any;
        centerCode: any;
        activeFarmers: number;
        totalFarmers: number;
        collectionCount: number;
        totalLiters: number;
        totalKg: number;
        avgFat: number | null;
        avgSnf: number | null;
        totalAmount: number;
    }[];
    document: CanonicalReportDocument;
}>;
export declare function buildFarmerCollectionReport(ctx: ReportRequestContext): Promise<{
    reportType: string;
    summary: {
        farmerCount: number;
        totalKg: number;
        totalLiters: number;
        totalAmount: number;
    };
    data: {
        customerId: any;
        farmerCode: any;
        farmerName: any;
        centerName: any;
        collectionCount: number;
        totalLiters: number;
        totalKg: number;
        cowAmount: number;
        buffaloAmount: number;
        avgFat: number | null;
        avgSnf: number | null;
        totalAmount: number;
    }[];
    document: CanonicalReportDocument;
}>;
export declare function buildBillingObligationsReport(ctx: ReportRequestContext): Promise<{
    reportType: string;
    summary: {
        totalBills: number;
        paidCount: number;
        partialCount: number;
        unpaidCount: number;
        cancelledCount: number;
        totalNetPayable: number;
        totalPaid: number;
        totalRemainingDue: number;
    };
    payoutStatusSummary: {
        status: string;
        statusLabel: string;
        count: number;
        totalAmount: number;
    }[];
    data: {
        billId: any;
        billNumber: any;
        farmerCode: any;
        farmerName: any;
        centerName: any;
        period: any;
        grossMilk: number;
        deductions: number;
        netPayable: number;
        paidAmount: number;
        remainingDue: number;
        billStatus: string;
        billStatusLabel: string;
        paymentStatus: string;
        paymentStatusLabel: string;
    }[];
    document: CanonicalReportDocument;
}>;
export declare function buildPendingApprovalsReport(ctx: ReportRequestContext): Promise<{
    reportType: string;
    summary: {
        pendingFarmers: number;
        pendingAdvances: number;
        pendingRateCharts: number;
        totalPending: number;
    };
    data: {
        category: string;
        date: string;
        reference: any;
        subject: string;
        centerName: any;
        amount: number | null;
        status: string;
    }[];
    document: CanonicalReportDocument;
}>;
export declare function buildRateChartsReport(ctx: ReportRequestContext): Promise<{
    reportType: string;
    summary: {
        totalVersions: number;
        approvedVersions: number;
    };
    data: {
        chartName: any;
        category: string;
        centerName: any;
        version: string;
        axesMode: string;
        unit: string;
        baseRate: number | null;
        effectiveFrom: string;
        status: string;
        rawStatus: string;
        isApproved: boolean;
    }[];
    document: CanonicalReportDocument;
}>;
export declare function buildRegistrationDirectoryReport(ctx: ReportRequestContext): Promise<{
    reportType: string;
    summary: {
        totalFarmers: number;
        activeCount: number;
        pendingCount: number;
        rejectedCount: number;
    };
    data: {
        farmerCode: any;
        farmerName: any;
        phoneMask: string;
        centerName: any;
        registrationStatus: string;
        accountStatus: string;
        bankStatus: string;
        createdAt: string;
    }[];
    document: CanonicalReportDocument;
}>;
export declare function buildAuditHistoryReport(ctx: ReportRequestContext): Promise<{
    reportType: string;
    summary: {
        count: number;
    };
    data: {
        date: string;
        action: string;
        entityType: string;
        entityId: string;
        operator: any;
        role: any;
        centerName: any;
    }[];
    document: CanonicalReportDocument;
}>;
//# sourceMappingURL=ReportingService.d.ts.map