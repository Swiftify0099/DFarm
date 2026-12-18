import type { ReportLocale } from './ReportLocalization.js';
export type ReportCellType = 'string' | 'number' | 'currency' | 'quantity' | 'percent' | 'date';
export interface ReportColumnDef {
    key: string;
    header: string;
    type: ReportCellType;
    decimals?: number;
    align?: 'left' | 'center' | 'right';
    widthRatio?: number;
}
export interface ReportDatasetSheet {
    name: string;
    title?: string;
    columns: ReportColumnDef[];
    rows: Array<Record<string, string | number | boolean | null | undefined>>;
    totalsRow?: Record<string, string | number | null | undefined>;
}
export interface ReportKpiItem {
    label: string;
    value: string;
    tone?: 'neutral' | 'good' | 'warn' | 'bad';
}
export interface ReportPartyInfo {
    label: string;
    value: string;
}
export interface CanonicalReportDocument {
    documentType: string;
    title: string;
    subtitle?: string;
    referenceNumber: string;
    dairyName: string;
    centerLabel: string;
    periodLabel: string;
    generatedAtIso: string;
    locale: ReportLocale;
    orientation?: 'portrait' | 'landscape';
    partyInfo?: ReportPartyInfo[];
    kpis?: ReportKpiItem[];
    sheets: ReportDatasetSheet[];
    notes?: string[];
}
//# sourceMappingURL=ReportTypes.d.ts.map