import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { AppError } from '../../shared/errors/app-error.js';
const DEFAULT_MAX_PAGES = 8;
const DEFAULT_SCALE = 2.0;
const DEFAULT_MAX_DIMENSION_PX = 2048;
const DEFAULT_MAX_TOTAL_IMAGE_BYTES = 6 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 30000;
function readPositiveNumber(raw, fallback, min, max) {
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0)
        return fallback;
    return Math.min(max, Math.max(min, num));
}
export function resolvePdfRenderOptions(overrides) {
    return {
        maxPages: Math.floor(readPositiveNumber(overrides?.maxPages ?? process.env.VISION_OCR_PDF_MAX_PAGES, DEFAULT_MAX_PAGES, 1, 20)),
        scale: readPositiveNumber(overrides?.scale ?? process.env.VISION_OCR_PDF_SCALE, DEFAULT_SCALE, 1.0, 3.0),
        maxDimensionPx: Math.floor(readPositiveNumber(overrides?.maxDimensionPx ?? process.env.VISION_OCR_PDF_MAX_DIMENSION_PX, DEFAULT_MAX_DIMENSION_PX, 512, 4096)),
        maxTotalImageBytes: Math.floor(readPositiveNumber(overrides?.maxTotalImageBytes ?? process.env.VISION_OCR_PDF_MAX_TOTAL_IMAGE_BYTES, DEFAULT_MAX_TOTAL_IMAGE_BYTES, 256 * 1024, 12 * 1024 * 1024)),
        timeoutMs: Math.floor(readPositiveNumber(overrides?.timeoutMs ?? process.env.VISION_OCR_PDF_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, 1000, 120000)),
    };
}
let cachedPdfDepsPromise = null;
async function loadPdfRuntimeDeps() {
    if (!cachedPdfDepsPromise) {
        cachedPdfDepsPromise = (async () => {
            try {
                const require = createRequire(import.meta.url);
                const pdfjsPkgDir = path.dirname(require.resolve('pdfjs-dist/package.json'));
                const standardFontDataUrl = pathToFileURL(path.join(pdfjsPkgDir, 'standard_fonts')).href + '/';
                const cMapUrl = pathToFileURL(path.join(pdfjsPkgDir, 'cmaps')).href + '/';
                const [pdfjsLib, canvasMod] = await Promise.all([
                    import('pdfjs-dist/legacy/build/pdf.mjs'),
                    import('@napi-rs/canvas'),
                ]);
                if (typeof pdfjsLib?.getDocument !== 'function' || typeof canvasMod?.createCanvas !== 'function') {
                    throw new Error('PDF rendering runtime exports are incomplete.');
                }
                return {
                    pdfjsLib,
                    createCanvas: canvasMod.createCanvas,
                    standardFontDataUrl,
                    cMapUrl,
                };
            }
            catch (err) {
                cachedPdfDepsPromise = null;
                throw new AppError('Server-side PDF-to-image rendering is unavailable in the current runtime. Upload JPG, PNG, or WebP images instead.', 501, 'PDF_OCR_NOT_SUPPORTED', { cause: err instanceof Error ? err.message : 'runtime_unavailable' });
            }
        })();
    }
    return cachedPdfDepsPromise;
}
function classifyPdfLoadError(err) {
    if (err instanceof AppError)
        return err;
    const name = String(err?.name || '');
    const message = String(err?.message || '');
    if (name === 'PasswordException' || /password|encrypted/i.test(message)) {
        return new AppError('Encrypted or password-protected PDF files are not supported for Vision OCR. Upload an unlocked PDF or export pages as JPG/PNG images.', 400, 'PDF_ENCRYPTED_NOT_SUPPORTED');
    }
    return new AppError('Uploaded PDF is invalid or corrupted and could not be rendered for Vision OCR.', 400, 'INVALID_PDF_DOCUMENT');
}
function computeBoundedScale(baseWidth, baseHeight, targetScale, maxDimensionPx) {
    const safeW = Math.max(1, baseWidth);
    const safeH = Math.max(1, baseHeight);
    const maxDimAtTarget = Math.max(safeW, safeH) * targetScale;
    const areaAtTarget = safeW * safeH * targetScale * targetScale;
    const maxArea = maxDimensionPx * maxDimensionPx;
    let scale = targetScale;
    if (maxDimAtTarget > maxDimensionPx) {
        scale = Math.min(scale, maxDimensionPx / Math.max(safeW, safeH));
    }
    if (areaAtTarget > maxArea) {
        scale = Math.min(scale, Math.sqrt(maxArea / (safeW * safeH)));
    }
    return Math.max(0.25, scale);
}
export class PdfJsCanvasPageRenderer {
    async renderPdfBufferToImages(pdfBuffer, options) {
        if (!Buffer.isBuffer(pdfBuffer) || pdfBuffer.byteLength === 0) {
            throw new AppError('Uploaded PDF contains zero bytes.', 400, 'EMPTY_DOCUMENT');
        }
        if (pdfBuffer.subarray(0, 4).toString('utf8') !== '%PDF') {
            throw new AppError('Uploaded PDF header is invalid.', 400, 'INVALID_PDF_HEADER');
        }
        const opts = resolvePdfRenderOptions(options);
        const { pdfjsLib, createCanvas, standardFontDataUrl, cMapUrl } = await loadPdfRuntimeDeps();
        let timedOut = false;
        let loadingTask = null;
        let pdfDoc = null;
        const timer = setTimeout(() => {
            timedOut = true;
            void loadingTask?.destroy?.().catch(() => { });
        }, opts.timeoutMs);
        try {
            const checkTimeout = () => {
                if (timedOut) {
                    throw new AppError(`PDF rendering timed out after ${opts.timeoutMs}ms. Split the PDF or upload JPG/PNG page images.`, 504, 'PDF_RENDER_TIMEOUT');
                }
            };
            try {
                loadingTask = pdfjsLib.getDocument({
                    data: new Uint8Array(pdfBuffer),
                    standardFontDataUrl,
                    cMapUrl,
                    cMapPacked: true,
                    useSystemFonts: false,
                    disableFontFace: true,
                    isEvalSupported: false,
                    verbosity: pdfjsLib.VerbosityLevel?.ERRORS ?? 0,
                });
                pdfDoc = await loadingTask.promise;
            }
            catch (err) {
                checkTimeout();
                throw classifyPdfLoadError(err);
            }
            checkTimeout();
            const numPages = Number(pdfDoc?.numPages || 0);
            if (!Number.isInteger(numPages) || numPages <= 0) {
                throw new AppError('Uploaded PDF contains no renderable pages.', 400, 'INVALID_PDF_DOCUMENT');
            }
            if (numPages > opts.maxPages) {
                throw new AppError(`PDF has ${numPages} pages, which exceeds the limit of ${opts.maxPages} pages per OCR request. Split the PDF or upload individual page images (no pages were dropped).`, 413, 'PDF_PAGE_LIMIT_EXCEEDED', { pageCount: numPages, maxPages: opts.maxPages });
            }
            class NodeCanvasFactory {
                create(width, height) {
                    const canvas = createCanvas(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height)));
                    const context = canvas.getContext('2d');
                    return { canvas, context };
                }
                reset(canvasAndContext, width, height) {
                    canvasAndContext.canvas.width = Math.max(1, Math.ceil(width));
                    canvasAndContext.canvas.height = Math.max(1, Math.ceil(height));
                }
                destroy(canvasAndContext) {
                    if (canvasAndContext?.canvas) {
                        canvasAndContext.canvas.width = 0;
                        canvasAndContext.canvas.height = 0;
                    }
                    canvasAndContext.canvas = null;
                    canvasAndContext.context = null;
                }
            }
            const canvasFactory = new NodeCanvasFactory();
            const renderedPngPages = [];
            let totalPngBytes = 0;
            for (let pageNumber = 1; pageNumber <= numPages; pageNumber++) {
                checkTimeout();
                let page = null;
                let cc = null;
                try {
                    page = await pdfDoc.getPage(pageNumber);
                    checkTimeout();
                    const baseViewport = page.getViewport({ scale: 1.0 });
                    const effectiveScale = computeBoundedScale(baseViewport.width, baseViewport.height, opts.scale, opts.maxDimensionPx);
                    const viewport = page.getViewport({ scale: effectiveScale });
                    const pixelWidth = Math.max(1, Math.ceil(viewport.width));
                    const pixelHeight = Math.max(1, Math.ceil(viewport.height));
                    cc = canvasFactory.create(pixelWidth, pixelHeight);
                    // Paint opaque white background so dark text never composites onto black in vision encoders
                    cc.context.save();
                    cc.context.fillStyle = '#ffffff';
                    cc.context.fillRect(0, 0, pixelWidth, pixelHeight);
                    cc.context.restore();
                    await page.render({
                        canvasContext: cc.context,
                        viewport,
                        canvasFactory,
                    }).promise;
                    checkTimeout();
                    const pngBuffer = await cc.canvas.encode('png');
                    totalPngBytes += pngBuffer.byteLength;
                    renderedPngPages.push({
                        pageNumber,
                        pngBuffer,
                        width: pixelWidth,
                        height: pixelHeight,
                    });
                }
                catch (err) {
                    checkTimeout();
                    if (err instanceof AppError)
                        throw err;
                    throw classifyPdfLoadError(err);
                }
                finally {
                    try {
                        page?.cleanup?.();
                    }
                    catch {
                        // ignore cleanup errors
                    }
                    if (cc) {
                        canvasFactory.destroy(cc);
                    }
                }
            }
            // If PNG bytes stay within the upstream payload budget, return lossless PNGs.
            if (totalPngBytes <= opts.maxTotalImageBytes) {
                return renderedPngPages.map((p) => ({
                    pageNumber: p.pageNumber,
                    mimeType: 'image/png',
                    dataUrl: `data:image/png;base64,${p.pngBuffer.toString('base64')}`,
                    byteLength: p.pngBuffer.byteLength,
                    width: p.width,
                    height: p.height,
                }));
            }
            // Otherwise compact pages to high-quality JPEG (opaque white background already applied).
            const { loadImage } = await import('@napi-rs/canvas');
            const jpegPages = [];
            let totalJpegBytes = 0;
            for (const p of renderedPngPages) {
                checkTimeout();
                const img = await loadImage(p.pngBuffer);
                const cc = canvasFactory.create(p.width, p.height);
                try {
                    cc.context.fillStyle = '#ffffff';
                    cc.context.fillRect(0, 0, p.width, p.height);
                    cc.context.drawImage(img, 0, 0, p.width, p.height);
                    const jpegBuffer = await cc.canvas.encode('jpeg', 85);
                    totalJpegBytes += jpegBuffer.byteLength;
                    jpegPages.push({
                        pageNumber: p.pageNumber,
                        mimeType: 'image/jpeg',
                        dataUrl: `data:image/jpeg;base64,${jpegBuffer.toString('base64')}`,
                        byteLength: jpegBuffer.byteLength,
                        width: p.width,
                        height: p.height,
                    });
                }
                finally {
                    canvasFactory.destroy(cc);
                }
            }
            if (totalJpegBytes > opts.maxTotalImageBytes) {
                throw new AppError(`Rendered PDF pages (${Math.ceil(totalJpegBytes / 1024)} KB) exceed the maximum Vision OCR image payload budget (${Math.floor(opts.maxTotalImageBytes / 1024)} KB). Split the PDF into fewer pages or upload cropped JPG/PNG images.`, 413, 'PDF_RENDER_PAYLOAD_TOO_LARGE', {
                    pageCount: numPages,
                    renderedBytes: totalJpegBytes,
                    maxTotalImageBytes: opts.maxTotalImageBytes,
                });
            }
            return jpegPages;
        }
        finally {
            clearTimeout(timer);
            try {
                await pdfDoc?.cleanup?.();
            }
            catch {
                // ignore cleanup error
            }
            try {
                await loadingTask?.destroy?.();
            }
            catch {
                // ignore destroy error
            }
        }
    }
}
export const defaultPdfPageRenderer = new PdfJsCanvasPageRenderer();
//# sourceMappingURL=PdfPageRenderer.js.map