import type { CanonicalReportDocument } from './ReportTypes.js';
/**
 * Neutralizes spreadsheet formula injection (CSV/Excel DDE & formula evaluation)
 * on untrusted strings starting with =, +, -, @, tab, or carriage return.
 */
export declare function sanitizeFormulaString(value: unknown): string;
export declare function escapeCsvCell(value: unknown, isNumericLiteral?: boolean): string;
export declare function buildCsvReportBuffer(doc: CanonicalReportDocument): Buffer;
export declare function buildXlsxReportBuffer(doc: CanonicalReportDocument): Buffer;
//# sourceMappingURL=ReportSpreadsheetExporter.d.ts.map