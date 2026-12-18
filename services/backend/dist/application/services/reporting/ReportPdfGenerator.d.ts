import type { CanonicalReportDocument } from './ReportTypes.js';
import { type ReportLocale } from './ReportLocalization.js';
interface ResolvedFontSpec {
    regularPath: string | null;
    regularFamily?: string;
    boldPath: string | null;
    boldFamily?: string;
    familyName: string;
}
export declare function resolveIndicPdfFontSpec(locale?: ReportLocale): ResolvedFontSpec;
export declare function buildPdfReportBuffer(inputDoc: CanonicalReportDocument): Promise<Buffer>;
export {};
//# sourceMappingURL=ReportPdfGenerator.d.ts.map