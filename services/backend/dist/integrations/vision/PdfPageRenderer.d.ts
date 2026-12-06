export interface RenderedPdfPage {
    pageNumber: number;
    mimeType: 'image/png' | 'image/jpeg';
    dataUrl: string;
    byteLength: number;
    width: number;
    height: number;
}
export interface PdfRenderOptions {
    maxPages?: number;
    scale?: number;
    maxDimensionPx?: number;
    maxTotalImageBytes?: number;
    timeoutMs?: number;
}
export interface PdfPageRenderer {
    renderPdfBufferToImages(pdfBuffer: Buffer, options?: PdfRenderOptions): Promise<RenderedPdfPage[]>;
}
export declare function resolvePdfRenderOptions(overrides?: PdfRenderOptions): Required<PdfRenderOptions>;
export declare class PdfJsCanvasPageRenderer implements PdfPageRenderer {
    renderPdfBufferToImages(pdfBuffer: Buffer, options?: PdfRenderOptions): Promise<RenderedPdfPage[]>;
}
export declare const defaultPdfPageRenderer: PdfPageRenderer;
//# sourceMappingURL=PdfPageRenderer.d.ts.map