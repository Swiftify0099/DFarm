import type { Request, Response } from 'express';
import { type IDatabaseClient } from '../../../infrastructure/database/TenantDatabaseManager.js';
import { type ReportLocale } from './ReportLocalization.js';
import type { CanonicalReportDocument } from './ReportTypes.js';
export declare const FARMER_DOCUMENT_TYPES: readonly ["ACCOUNT_STATEMENT", "MILK_COLLECTION", "MONTHLY_BILL", "PAYMENT_RECEIPT", "ADVANCE_STATEMENT", "ADVANCE_RECOVERY", "ANNUAL_BONUS", "OUTSTANDING_BALANCE"];
export type FarmerDocumentType = (typeof FARMER_DOCUMENT_TYPES)[number];
export declare function parseFarmerDocumentType(raw?: unknown): FarmerDocumentType | null;
export declare function recordReportAuditEvent(db: Pick<IDatabaseClient, 'query'>, params: {
    organizationId: string;
    centerId?: string | null;
    userId?: string | null;
    action: string;
    entityType: string;
    entityId?: string;
    metadata: Record<string, string | number | boolean | null>;
}): Promise<void>;
export declare function sendCanonicalExportResponse(res: Response, doc: CanonicalReportDocument, format: 'json' | 'csv' | 'xlsx' | 'pdf', filenameBase: string, extraJson?: Record<string, any>): Promise<void>;
export interface FarmerDocQueryOptions {
    organizationId: string;
    customerId?: string;
    docType: FarmerDocumentType;
    fromDate?: string;
    toDate?: string;
    recordId?: string;
    locale?: ReportLocale;
}
export interface FarmerDocumentResult {
    document: CanonicalReportDocument;
    summary: Record<string, any>;
    customerId: string;
    centerId: string | null;
}
export declare function buildFarmerDocument(req: Request, options: FarmerDocQueryOptions): Promise<FarmerDocumentResult>;
//# sourceMappingURL=FarmerDocumentService.d.ts.map