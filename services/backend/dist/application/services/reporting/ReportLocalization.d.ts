export type ReportLocale = 'en' | 'mr' | 'kn';
export declare function normalizeReportLocale(raw?: unknown): ReportLocale;
export declare function maskPhoneNumber(raw?: string | null): string;
export declare function maskAccountNumber(raw?: string | null): string;
export declare function formatReportCurrency(amount: number, locale?: ReportLocale): string;
export declare function formatReportNumber(value: number | null | undefined, locale?: ReportLocale, decimals?: number): string;
export declare function formatReportDate(raw: string | Date | null | undefined, locale?: ReportLocale): string;
export declare function formatReportDateTime(raw: string | Date | null | undefined, locale?: ReportLocale): string;
export declare const REPORT_STRINGS: Record<ReportLocale, Record<string, string>>;
export declare function tr(locale: ReportLocale, key: string, params?: Record<string, string | number>): string;
export declare function trStatus(locale: ReportLocale, raw?: string | null): string;
//# sourceMappingURL=ReportLocalization.d.ts.map