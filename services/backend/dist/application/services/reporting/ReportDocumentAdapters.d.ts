import type { ReportRequestContext } from './ReportingService.js';
import type { CanonicalReportDocument } from './ReportTypes.js';
export declare function adaptCollectionsToDocument(ctx: ReportRequestContext, summary: {
    totalRecords: number;
    totalKg: number;
    totalLiters: number;
    unknownUnitCount: number;
    totalAmount: number;
    averageFat: number;
    averageSnf: number;
}, rows: Array<{
    date: string;
    shift: string;
    farmerCode: string;
    customerName: string;
    milkCategory: string;
    measurementUnit: string;
    quantity: number;
    fatPercentage: number | null;
    snfPercentage: number | null;
    clrDensity?: number | null;
    ratePerUnit: number;
    totalAmount: number;
    status: string;
}>): CanonicalReportDocument;
export declare function adaptProfitLossToDocument(ctx: ReportRequestContext, pnl: any): CanonicalReportDocument;
export declare function adaptAdvancesToDocument(ctx: ReportRequestContext, report: any): CanonicalReportDocument;
export declare function adaptBonusToDocument(ctx: ReportRequestContext, report: any): CanonicalReportDocument;
export declare function adaptMilkSalesToDocument(ctx: ReportRequestContext, summary: any, retailSales: any[], bulkDispatches: any[]): CanonicalReportDocument;
export declare function adaptCashBankToDocument(ctx: ReportRequestContext, summary: any, entries: any[]): CanonicalReportDocument;
export declare function adaptOutstandingToDocument(ctx: ReportRequestContext, summary: any, items: any[]): CanonicalReportDocument;
export declare function adaptFeedToDocument(ctx: ReportRequestContext, summary: any, inventory: any[], sales: any[]): CanonicalReportDocument;
export declare function adaptStaffActivityToDocument(ctx: ReportRequestContext, operatorCollections: any[], recentAuditEvents: any[]): CanonicalReportDocument;
export declare function adaptDeviceHealthToDocument(ctx: ReportRequestContext, devices: any[], syncConflicts: any[]): CanonicalReportDocument;
//# sourceMappingURL=ReportDocumentAdapters.d.ts.map