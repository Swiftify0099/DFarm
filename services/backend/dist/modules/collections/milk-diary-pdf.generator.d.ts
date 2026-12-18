import { type ReportLocale } from '../../application/services/reporting/ReportLocalization.js';
export interface MilkDiaryPdfEntry {
    collectionDate: string;
    collectionTime: string;
    shift: 'MORNING' | 'EVENING';
    animalType: 'COW' | 'BUFFALO';
    measurementUnit?: 'KG' | 'LITERS';
    quantityLiters: number;
    fatPercentage: number;
    snfPercentage: number;
    ratePerLiter: number;
    totalAmount: number;
    receiptNumber: string;
    operatorName?: string;
}
export interface MilkDiaryPdfParams {
    dairyName: string;
    dairyCode?: string | null;
    centerName?: string | null;
    customerName: string;
    farmerCode?: string | null;
    maskedMobile?: string | null;
    locale?: ReportLocale | string;
    filterSummary: {
        rangeLabel: string;
        startDate?: string;
        endDate?: string;
        shift: string;
        animalType: string;
    };
    entries: MilkDiaryPdfEntry[];
}
export declare class MilkDiaryPdfGenerator {
    /**
     * Generates a multi-page A4 Customer Milk Collection Dairy Book PDF
     * using Unicode Indic fonts (EN/MR/KN), strict KG/LITERS separation, and Forest Green branding.
     */
    static generate(params: MilkDiaryPdfParams): Promise<Buffer>;
}
//# sourceMappingURL=milk-diary-pdf.generator.d.ts.map