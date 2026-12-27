import { z } from 'zod';
import { analyzeRateMatrixCompleteness, detectMilkCategoryFromDocumentText, roundHalfUp, } from '@dfarm/shared-types';
import { AppError } from '../../shared/errors/app-error.js';
import { defaultPdfPageRenderer } from './PdfPageRenderer.js';
const DEFAULT_VISION_OCR_MAX_TOKENS = 16384;
const MIN_VISION_OCR_MAX_TOKENS = 1024;
const MAX_VISION_OCR_MAX_TOKENS = 65536;
const DEFAULT_VISION_OCR_MAX_RETRIES = 2;
const MAX_VISION_OCR_MAX_RETRIES = 3;
const DEFAULT_VISION_OCR_RETRY_BASE_DELAY_MS = 1000;
const MAX_VISION_OCR_RETRY_DELAY_MS = 30_000;
const MIN_RETRY_EXECUTION_MARGIN_MS = 500;
const DEFAULT_GOOGLE_GEMINI_FALLBACK_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const SUPPORTED_THINKING_LEVELS = new Set(['minimal', 'low', 'medium', 'high', 'off']);
const STRICT_DECIMAL_RE = /^-?\d+(?:\.\d+)?$/;
function coerceStrictFiniteNumberOrNull(value) {
    if (value === null || value === undefined || value === '')
        return null;
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : value;
    }
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!trimmed)
            return null;
        if (STRICT_DECIMAL_RE.test(trimmed)) {
            const parsed = Number(trimmed);
            if (Number.isFinite(parsed))
                return parsed;
        }
    }
    return value;
}
const NullableStrictNumberSchema = z.preprocess(coerceStrictFiniteNumberOrNull, z.number().finite().nullable());
const RawOcrRowSchema = z.object({
    fat: NullableStrictNumberSchema.optional(),
    snf: NullableStrictNumberSchema.optional(),
    degree: NullableStrictNumberSchema.optional(),
    ratePerLiter: NullableStrictNumberSchema.optional(),
    confidence: z.preprocess(coerceStrictFiniteNumberOrNull, z.number().min(0).max(1).nullable()).optional(),
    rawText: z.string().nullable().optional(),
});
const RawOcrPayloadSchema = z.object({
    milkCategory: z.enum(['COW', 'BUFFALO']).nullable().optional(),
    axesMode: z.enum(['FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE']).nullable().optional(),
    documentTitle: z.string().nullable().optional(),
    effectiveDate: z.string().nullable().optional(),
    warnings: z.array(z.string()).optional(),
    rows: z.array(RawOcrRowSchema).min(1, 'Vision model returned no rate table rows'),
});
const RawCompactMatrixNoteSchema = z.object({
    fat: NullableStrictNumberSchema.optional(),
    snf: NullableStrictNumberSchema.optional(),
    confidence: z.preprocess(coerceStrictFiniteNumberOrNull, z.number().min(0).max(1).nullable()).optional(),
    rawText: z.string().nullable().optional(),
});
const RawCompactMatrixPayloadSchema = z.object({
    milkCategory: z.enum(['COW', 'BUFFALO']).nullable().optional(),
    axesMode: z.enum(['FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE']).nullable().optional(),
    documentTitle: z.string().nullable().optional(),
    effectiveDate: z.string().nullable().optional(),
    warnings: z.array(z.string()).optional(),
    snfValues: z.array(NullableStrictNumberSchema).nullable().optional(),
    fatRows: z.array(z.array(NullableStrictNumberSchema)).min(1, 'Vision model returned no rate table rows'),
    cellNotes: z.array(RawCompactMatrixNoteSchema).nullable().optional(),
});
function hasRepeatedFatWithoutSnf(rows) {
    const anySnf = rows.some((r) => typeof r.snf === 'number' && Number.isFinite(r.snf));
    if (anySnf)
        return false;
    const fatCounts = new Map();
    for (const r of rows) {
        if (typeof r.fat === 'number' && Number.isFinite(r.fat)) {
            const k = roundHalfUp(r.fat, 1).toFixed(1);
            fatCounts.set(k, (fatCounts.get(k) || 0) + 1);
            if ((fatCounts.get(k) || 0) > 1)
                return true;
        }
    }
    return false;
}
/**
 * Expands either the standard `rows` payload or the compact 2D matrix payload
 * (`snfValues` + `fatRows` for FAT_SNF, or `fatRows: [[fat, rate], ...]` for FAT_ONLY)
 * into the canonical validated `rows` structure without silently dropping or shifting cells.
 */
export function expandVisionOcrCandidate(candidate, targetAxesMode) {
    // Legacy / explicit row-object layout stays untouched; fall through to fatRows when rows is null/empty alongside fatRows
    if (Array.isArray(candidate.rows) &&
        (candidate.rows.length > 0 || !Array.isArray(candidate.fatRows) || candidate.fatRows.length === 0)) {
        const validated = RawOcrPayloadSchema.safeParse(candidate);
        if (validated.success) {
            const repeatedFatNoSnf = hasRepeatedFatWithoutSnf(validated.data.rows);
            return {
                success: true,
                data: validated.data,
                layoutUsed: 'rows',
                matrixDefect: repeatedFatNoSnf ? 'MISSING_SNF_HEADERS_IN_2D_MATRIX' : null,
            };
        }
        return {
            success: false,
            issues: validated.error.issues.map((i) => ({
                path: i.path.join('.'),
                code: i.code,
                message: sanitizeSafeDiagnosticField(i.message, 160) || 'Invalid field',
            })),
        };
    }
    // Compact matrix layout: ~10x fewer output tokens for dense FAT×SNF and FAT-only tables
    if (Array.isArray(candidate.fatRows)) {
        const validated = RawCompactMatrixPayloadSchema.safeParse(candidate);
        if (!validated.success) {
            return {
                success: false,
                issues: validated.error.issues.map((i) => ({
                    path: i.path.join('.'),
                    code: i.code,
                    message: sanitizeSafeDiagnosticField(i.message, 160) || 'Invalid field',
                })),
            };
        }
        const matrix = validated.data;
        const warnings = [...(matrix.warnings || [])];
        const snfValues = Array.isArray(matrix.snfValues) ? matrix.snfValues : [];
        const hasSnfHeader = snfValues.length > 0;
        const hasMultiColumnRows = matrix.fatRows.some((entry) => Array.isArray(entry) && entry.length > 2);
        const isExplicitCompactFatOnly = matrix.axesMode === 'FAT_ONLY' && !hasSnfHeader && !hasMultiColumnRows;
        if (matrix.axesMode === 'FAT_SNF_DEGREE' || (targetAxesMode === 'FAT_SNF_DEGREE' && !hasSnfHeader && !isExplicitCompactFatOnly)) {
            return {
                success: false,
                issues: [
                    {
                        path: 'rows',
                        code: 'custom',
                        message: 'FAT_SNF_DEGREE requires explicit rows with degree values.',
                    },
                ],
            };
        }
        if ((hasMultiColumnRows || targetAxesMode === 'FAT_SNF') && !hasSnfHeader) {
            return {
                success: false,
                issues: [
                    {
                        path: 'snfValues',
                        code: 'custom',
                        message: hasMultiColumnRows
                            ? 'Compact 2D matrix has multiple rate columns per Fat row but is missing snfValues header array.'
                            : 'Compact FAT_SNF matrix payload is missing snfValues header array.',
                    },
                ],
            };
        }
        // Track duplicate or missing SNF column headers explicitly instead of silently mapping duplicates
        const snfHeaderCounts = new Map();
        const duplicateSnfHeaders = new Set();
        const missingSnfHeaderCols = [];
        if (hasSnfHeader) {
            for (let i = 0; i < snfValues.length; i++) {
                const val = snfValues[i];
                if (typeof val === 'number' && Number.isFinite(val)) {
                    const key = roundHalfUp(val, 1).toFixed(1);
                    const nextCount = (snfHeaderCounts.get(key) || 0) + 1;
                    snfHeaderCounts.set(key, nextCount);
                    if (nextCount > 1)
                        duplicateSnfHeaders.add(key);
                }
                else {
                    missingSnfHeaderCols.push(i + 1);
                }
            }
            if (duplicateSnfHeaders.size > 0) {
                warnings.push(`DUPLICATE_SNF_HEADER: Duplicate SNF header value(s) detected (${Array.from(duplicateSnfHeaders).join(', ')}); verify printed SNF column headers manually.`);
            }
            if (missingSnfHeaderCols.length > 0) {
                warnings.push(`MISSING_SNF_HEADER: SNF header column(s) #${missingSnfHeaderCols.join(', #')} were null/unreadable; verify printed SNF headers manually.`);
            }
        }
        const noteMap = new Map();
        for (const note of matrix.cellNotes || []) {
            const f = typeof note.fat === 'number' && Number.isFinite(note.fat) ? roundHalfUp(note.fat, 1).toFixed(1) : null;
            const s = typeof note.snf === 'number' && Number.isFinite(note.snf) ? roundHalfUp(note.snf, 1).toFixed(1) : null;
            if (f !== null) {
                noteMap.set(`${f}|${s ?? 'NONE'}`, {
                    confidence: note.confidence ?? null,
                    rawText: note.rawText ?? null,
                });
            }
        }
        const expandedRows = [];
        const expectedFatValues = [];
        if ((targetAxesMode === 'FAT_ONLY' || isExplicitCompactFatOnly) && !hasSnfHeader) {
            for (let rIdx = 0; rIdx < matrix.fatRows.length; rIdx++) {
                const entry = matrix.fatRows[rIdx] || [];
                const fat = entry.length >= 1 && typeof entry[0] === 'number' && Number.isFinite(entry[0]) ? entry[0] : null;
                if (fat !== null)
                    expectedFatValues.push(fat);
                const ratePerLiter = entry.length >= 2 && typeof entry[1] === 'number' && Number.isFinite(entry[1]) ? entry[1] : null;
                const rowLengthMismatch = entry.length !== 2;
                if (rowLengthMismatch) {
                    warnings.push(`MATRIX_ROW_LENGTH_MISMATCH: FAT_ONLY row #${rIdx + 1} (FAT=${fat ?? 'null'}) had ${entry.length} value(s), expected 2 [fat, rate]; verify manually.`);
                }
                const note = fat !== null ? noteMap.get(`${roundHalfUp(fat, 1).toFixed(1)}|NONE`) : undefined;
                expandedRows.push({
                    fat,
                    snf: null,
                    degree: null,
                    ratePerLiter,
                    confidence: rowLengthMismatch ? 0.4 : (note?.confidence ?? null),
                    rawText: rowLengthMismatch ? (note?.rawText ?? 'ROW_LENGTH_MISMATCH') : (note?.rawText ?? null),
                });
            }
        }
        else {
            for (let rIdx = 0; rIdx < matrix.fatRows.length; rIdx++) {
                const entry = matrix.fatRows[rIdx] || [];
                if (entry.length === 0) {
                    warnings.push(`MATRIX_EMPTY_ROW: Row #${rIdx + 1} was empty; verify manually against source chart.`);
                    expandedRows.push({
                        fat: null,
                        snf: null,
                        degree: null,
                        ratePerLiter: null,
                        confidence: 0,
                        rawText: 'EMPTY_MATRIX_ROW',
                    });
                    continue;
                }
                const fat = typeof entry[0] === 'number' && Number.isFinite(entry[0]) ? entry[0] : null;
                if (fat !== null)
                    expectedFatValues.push(fat);
                const rateCount = Math.max(0, entry.length - 1);
                const rowLengthMismatch = rateCount !== snfValues.length;
                if (rowLengthMismatch) {
                    warnings.push(`MATRIX_ROW_LENGTH_MISMATCH: FAT=${fat ?? `row#${rIdx + 1}`} row had ${rateCount} rate value(s) but snfValues header has ${snfValues.length} column(s); verify manually against source chart.`);
                }
                const colTotal = Math.max(snfValues.length, rateCount);
                for (let cIdx = 0; cIdx < colTotal; cIdx++) {
                    const snfRaw = cIdx < snfValues.length ? snfValues[cIdx] : null;
                    const snf = typeof snfRaw === 'number' && Number.isFinite(snfRaw) ? snfRaw : null;
                    const rateRaw = cIdx + 1 < entry.length ? entry[cIdx + 1] : null;
                    const ratePerLiter = typeof rateRaw === 'number' && Number.isFinite(rateRaw) ? rateRaw : null;
                    const note = fat !== null && snf !== null
                        ? noteMap.get(`${roundHalfUp(fat, 1).toFixed(1)}|${roundHalfUp(snf, 1).toFixed(1)}`)
                        : undefined;
                    const isDupHeader = snf !== null && duplicateSnfHeaders.has(roundHalfUp(snf, 1).toFixed(1));
                    expandedRows.push({
                        fat,
                        snf,
                        degree: null,
                        ratePerLiter,
                        confidence: rowLengthMismatch || isDupHeader ? 0.4 : (note?.confidence ?? null),
                        rawText: rowLengthMismatch
                            ? (note?.rawText ?? 'ROW_LENGTH_MISMATCH')
                            : isDupHeader
                                ? (note?.rawText ?? 'DUPLICATE_SNF_HEADER')
                                : (note?.rawText ?? null),
                    });
                }
            }
        }
        if (expandedRows.length === 0) {
            return {
                success: false,
                issues: [{ path: 'fatRows', code: 'custom', message: 'Vision model returned no rate table rows' }],
            };
        }
        const expectedSnfValues = snfValues.filter((v) => typeof v === 'number' && Number.isFinite(v));
        const expectedAxes = {
            fatValues: expectedFatValues,
            ...(hasSnfHeader ? { snfValues: expectedSnfValues } : {}),
        };
        const allSnfHeadersNull = hasSnfHeader && expectedSnfValues.length === 0;
        return {
            success: true,
            data: {
                milkCategory: matrix.milkCategory ?? null,
                axesMode: matrix.axesMode ?? null,
                documentTitle: matrix.documentTitle ?? null,
                effectiveDate: matrix.effectiveDate ?? null,
                warnings,
                rows: expandedRows,
            },
            layoutUsed: 'compact_matrix',
            expectedAxes,
            matrixDefect: allSnfHeadersNull ? 'MISSING_SNF_HEADERS_IN_2D_MATRIX' : null,
        };
    }
    // Neither `rows` nor `fatRows` present -> preserve standard Zod schema mismatch reporting
    const validated = RawOcrPayloadSchema.safeParse(candidate);
    if (validated.success) {
        return { success: true, data: validated.data, layoutUsed: 'rows' };
    }
    return {
        success: false,
        issues: validated.error.issues.map((i) => ({
            path: i.path.join('.'),
            code: i.code,
            message: sanitizeSafeDiagnosticField(i.message, 160) || 'Invalid field',
        })),
    };
}
function describeJsonRootType(value) {
    if (value === null)
        return 'null';
    if (Array.isArray(value))
        return 'array';
    return typeof value;
}
/**
 * Normalizes a parsed Vision OCR JSON response into a candidate root object.
 * Unwraps a singleton top-level array `[payload]` only when it contains a single
 * non-null object; rejects empty arrays, multi-element arrays, nested arrays,
 * and non-object roots with safe VISION_OCR_SCHEMA_MISMATCH diagnostics.
 */
export function normalizeVisionOcrPayload(parsedRaw, modelId) {
    const safeModelId = sanitizeSafeDiagnosticField(modelId, 120);
    const actualRootType = describeJsonRootType(parsedRaw);
    const buildDetails = (extra = {}) => ({
        expectedRootType: 'object',
        actualRootType,
        singletonArrayUnwrapped: false,
        ...(safeModelId ? { modelId: safeModelId } : {}),
        ...extra,
    });
    if (Array.isArray(parsedRaw)) {
        const arrayLength = parsedRaw.length;
        if (arrayLength === 0) {
            throw new AppError('Vision OCR payload violated structured schema: expected object, received empty array (length 0).', 502, 'VISION_OCR_SCHEMA_MISMATCH', buildDetails({ arrayLength }));
        }
        if (arrayLength > 1) {
            throw new AppError(`Vision OCR payload violated structured schema: expected single object, received top-level array of length ${arrayLength}. Multiple payload objects cannot be silently merged or truncated.`, 502, 'VISION_OCR_SCHEMA_MISMATCH', buildDetails({ arrayLength }));
        }
        const inner = parsedRaw[0];
        const innerType = describeJsonRootType(inner);
        if (inner === null || typeof inner !== 'object' || Array.isArray(inner)) {
            throw new AppError(`Vision OCR payload violated structured schema: expected object inside singleton array, received ${innerType}.`, 502, 'VISION_OCR_SCHEMA_MISMATCH', buildDetails({ arrayLength, elementType: innerType }));
        }
        return {
            candidate: inner,
            diagnostics: {
                expectedRootType: 'object',
                actualRootType,
                arrayLength,
                singletonArrayUnwrapped: true,
                ...(safeModelId ? { modelId: safeModelId } : {}),
            },
        };
    }
    if (parsedRaw === null || typeof parsedRaw !== 'object') {
        throw new AppError(`Vision OCR payload violated structured schema: expected object, received ${actualRootType}.`, 502, 'VISION_OCR_SCHEMA_MISMATCH', buildDetails());
    }
    return {
        candidate: parsedRaw,
        diagnostics: {
            expectedRootType: 'object',
            actualRootType,
            singletonArrayUnwrapped: false,
            ...(safeModelId ? { modelId: safeModelId } : {}),
        },
    };
}
const SUPPORTED_MIME_TYPES = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'application/pdf',
]);
const SUPPORTED_VISION_PROVIDERS = new Set([
    'OPENAI',
    'OPENAI_COMPATIBLE',
    'QWEN_VL',
    'GOOGLE_GEMINI',
]);
export function isOpenRouterApiKey(apiKey) {
    return /^sk-or-/i.test(String(apiKey || '').trim());
}
export function isBazaarLinkApiKey(apiKey) {
    return /^sk-bl-/i.test(String(apiKey || '').trim());
}
export function isGoogleGeminiApiKey(apiKey) {
    return /^AIza[0-9A-Za-z_-]{10,}$/.test(String(apiKey || '').trim());
}
export function isDirectOpenAiApiKey(apiKey) {
    const trimmed = String(apiKey || '').trim();
    return /^sk-(?!or-|bl-)/i.test(trimmed);
}
export function parseVisionBaseUrl(apiBaseUrl) {
    try {
        const parsed = new URL(apiBaseUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return null;
        }
        return parsed;
    }
    catch {
        return null;
    }
}
export function getSafeProviderHost(apiBaseUrl) {
    const parsed = parseVisionBaseUrl(apiBaseUrl);
    return parsed ? parsed.hostname.toLowerCase() : null;
}
export function isOpenAiBaseUrl(apiBaseUrl) {
    const parsed = parseVisionBaseUrl(apiBaseUrl);
    return parsed !== null && parsed.hostname.toLowerCase() === 'api.openai.com';
}
export function isOpenRouterBaseUrl(apiBaseUrl) {
    const parsed = parseVisionBaseUrl(apiBaseUrl);
    if (!parsed)
        return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'openrouter.ai' || host.endsWith('.openrouter.ai');
}
export function isBazaarLinkBaseUrl(apiBaseUrl) {
    const parsed = parseVisionBaseUrl(apiBaseUrl);
    if (!parsed)
        return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'bazaarlink.ai' || host === 'api.bazaarlink.ai' || host.endsWith('.bazaarlink.ai');
}
export function isGoogleGeminiBaseUrl(apiBaseUrl) {
    const parsed = parseVisionBaseUrl(apiBaseUrl);
    if (!parsed)
        return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'generativelanguage.googleapis.com';
}
export function isExactGoogleGeminiNativeBaseUrl(apiBaseUrl) {
    const parsed = parseVisionBaseUrl(apiBaseUrl);
    if (!parsed)
        return false;
    const normalizedPath = parsed.pathname.replace(/\/+$/, '');
    return (parsed.protocol === 'https:' &&
        parsed.hostname.toLowerCase() === 'generativelanguage.googleapis.com' &&
        parsed.port === '' &&
        parsed.username === '' &&
        parsed.password === '' &&
        parsed.search === '' &&
        parsed.hash === '' &&
        normalizedPath === '/v1beta');
}
export function isGoogleGeminiOpenAiCompatBaseUrl(apiBaseUrl) {
    const parsed = parseVisionBaseUrl(apiBaseUrl);
    if (!parsed)
        return false;
    return (parsed.hostname.toLowerCase() === 'generativelanguage.googleapis.com' &&
        /\/openai\/?$/i.test(parsed.pathname));
}
export function shouldRenderPdfToImages(config) {
    if (config.provider === 'GOOGLE_GEMINI' || isBazaarLinkBaseUrl(config.apiBaseUrl)) {
        return true;
    }
    return config.provider === 'OPENAI_COMPATIBLE' && /qwen/i.test(String(config.modelId || ''));
}
export function sanitizeUpstreamErrorText(rawText) {
    if (!rawText)
        return '';
    return rawText
        .replace(/\bBearer\s+[A-Za-z0-9._*+-]+/gi, 'Bearer [REDACTED]')
        .replace(/\b(?:sk|pk|rk|or)-[A-Za-z0-9_*-]{4,}/gi, '[REDACTED_KEY]')
        .replace(/\bAIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
        .replace(/data:[^;\s"']+;base64,[A-Za-z0-9+/=\s]{24,}/gi, 'data:[REDACTED_MIME];base64,[REDACTED]')
        .replace(/(["']?(?:x-goog-api-key|api[_-]?key|authorization|token|secret|password)["']?\s*[:=]\s*["']?)[^"'\s,;}\]]+/gi, '$1[REDACTED]')
        .replace(/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, '$1[REDACTED]:[REDACTED]@')
        .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]');
}
function sanitizeSafeDiagnosticField(value, maxLen = 160) {
    if (value === null || value === undefined)
        return undefined;
    const raw = String(value).replace(/[\r\n\t]+/g, ' ').trim();
    if (!raw)
        return undefined;
    const sanitized = sanitizeUpstreamErrorText(raw);
    return sanitized.length > maxLen ? `${sanitized.slice(0, maxLen)}...` : sanitized;
}
export function extractSafeUpstreamErrorInfo(rawBody, fallbackStatusText) {
    const safeStatusText = sanitizeSafeDiagnosticField(fallbackStatusText, 120);
    if (!rawBody || !rawBody.trim()) {
        return safeStatusText ? { upstreamErrorMessage: safeStatusText } : {};
    }
    let parsed = null;
    try {
        parsed = JSON.parse(rawBody);
    }
    catch {
        parsed = null;
    }
    if (parsed && typeof parsed === 'object') {
        const errObj = parsed?.error && typeof parsed.error === 'object' ? parsed.error : parsed;
        const rawCode = errObj?.status ?? errObj?.code ?? parsed?.code;
        const rawType = errObj?.type ?? parsed?.type;
        const rawMsg = errObj?.message ?? parsed?.message;
        const sanitizedMsg = sanitizeSafeDiagnosticField(rawMsg, 240);
        return {
            upstreamErrorCode: sanitizeSafeDiagnosticField(rawCode, 80),
            upstreamErrorType: sanitizeSafeDiagnosticField(rawType, 80),
            upstreamErrorMessage: sanitizedMsg || safeStatusText,
        };
    }
    const strippedText = rawBody
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return {
        upstreamErrorMessage: sanitizeSafeDiagnosticField(strippedText, 200) || safeStatusText,
    };
}
export function parseRetryAfterMs(retryAfterHeader) {
    if (!retryAfterHeader)
        return undefined;
    const trimmed = String(retryAfterHeader).trim();
    if (!trimmed)
        return undefined;
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
        const secs = Number.parseFloat(trimmed);
        if (!Number.isFinite(secs) || secs < 0)
            return undefined;
        return Math.min(MAX_VISION_OCR_RETRY_DELAY_MS, Math.max(0, Math.ceil(secs * 1000)));
    }
    const parsedMs = Date.parse(trimmed);
    if (!Number.isNaN(parsedMs)) {
        const diffMs = parsedMs - Date.now();
        return Math.min(MAX_VISION_OCR_RETRY_DELAY_MS, Math.max(0, diffMs));
    }
    return undefined;
}
function sleepWithAbort(delayMs, signal) {
    if (signal?.aborted) {
        return Promise.reject(new AppError('Vision OCR extraction was cancelled.', 499, 'VISION_OCR_CANCELLED', {
            failureLayer: 'CLIENT_CANCELLED',
            retryable: true,
        }));
    }
    if (delayMs <= 0)
        return Promise.resolve();
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        }, delayMs);
        timer.unref?.();
        const onAbort = () => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
            reject(new AppError('Vision OCR extraction was cancelled.', 499, 'VISION_OCR_CANCELLED', {
                failureLayer: 'CLIENT_CANCELLED',
                retryable: true,
            }));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
    });
}
export function buildUpstream402InsufficientCreditsError(rawBody, retryAfterHeader) {
    let parsed = null;
    if (rawBody && rawBody.trim()) {
        try {
            parsed = JSON.parse(rawBody);
        }
        catch {
            parsed = null;
        }
    }
    const errObj = parsed?.error && typeof parsed.error === 'object'
        ? parsed.error
        : parsed && typeof parsed === 'object'
            ? parsed
            : {};
    const rawMeta = errObj?.metadata && typeof errObj.metadata === 'object'
        ? errObj.metadata
        : parsed?.metadata && typeof parsed.metadata === 'object'
            ? parsed.metadata
            : {};
    const upstreamErrorCode = sanitizeSafeDiagnosticField(errObj?.code ?? parsed?.code, 64);
    const upstreamErrorType = sanitizeSafeDiagnosticField(errObj?.type ?? parsed?.type, 64);
    const metaRemedyHint = sanitizeSafeDiagnosticField(rawMeta?.remedy_hint, 180);
    const retryAfter = sanitizeSafeDiagnosticField(retryAfterHeader, 64);
    const rawMsg = String(errObj?.message || parsed?.message || rawBody || '').toLowerCase();
    const metaReasonLower = String(rawMeta?.reason || '').toLowerCase();
    const metaLimitSourceLower = String(rawMeta?.limit_source || '').toLowerCase();
    const typeLower = String(upstreamErrorType || '').toLowerCase();
    const combinedSignals = `${metaReasonLower} ${metaLimitSourceLower} ${typeLower} ${rawMsg}`;
    let defaultReason = 'PAYMENT_REQUIRED';
    let defaultLimitSource = 'PROVIDER_BILLING';
    let message = 'Vision OCR provider rejected the request due to a payment, available-credit, or spending-limit requirement (HTTP 402). Verify provider billing and key spend limits.';
    if (/\b(?:in[_-]?flight|inflight|request[_-]?budget)\b|can only afford|fewer\s+max_tokens/i.test(combinedSignals)) {
        defaultReason = 'IN_FLIGHT_BUDGET_EXHAUSTED';
        defaultLimitSource = 'IN_FLIGHT_BUDGET';
        message =
            'Vision OCR provider rejected the request (HTTP 402): in-flight request spending budget is exhausted. Add credits or reduce request spend budget before retrying.';
    }
    else if (/\b(?:api[_-]?key|key[_-]?limit|spend(?:ing)?[_-]?limit)\b|key\s+limit|spending\s+limit/i.test(combinedSignals)) {
        defaultReason = 'API_KEY_SPENDING_LIMIT_REACHED';
        defaultLimitSource = 'API_KEY';
        message =
            'Vision OCR provider rejected the request (HTTP 402): the configured API key spending limit has been reached. Increase the key spending limit or configure a funded key.';
    }
    else if (/\b(?:budget[_-]?cap|credit[_-]?limit)\b/i.test(combinedSignals)) {
        defaultReason = 'ACCOUNT_BUDGET_CAP_REACHED';
        defaultLimitSource = 'ACCOUNT_BUDGET';
        message =
            'Vision OCR provider rejected the request (HTTP 402): account budget cap or credit limit reached. Paid fallback is disabled for free-tier OCR.';
    }
    else if (/insufficient[_-]?credits?|account[_-]?credits?|more\s+credits?|credit\s+balance|no\s+credits?|\bcredits?\b/i.test(combinedSignals)) {
        defaultReason = 'ACCOUNT_CREDITS_EXHAUSTED';
        defaultLimitSource = 'ACCOUNT_CREDITS';
        message =
            'Vision OCR provider rejected the request (HTTP 402): available provider account credits are exhausted. Add credits to the configured Vision OCR account before retrying.';
    }
    const reason = sanitizeSafeDiagnosticField(rawMeta?.reason, 64) || defaultReason;
    const limitSource = sanitizeSafeDiagnosticField(rawMeta?.limit_source, 64) || defaultLimitSource;
    const details = {
        upstreamStatus: 402,
        ...(upstreamErrorCode ? { upstreamErrorCode } : {}),
        ...(upstreamErrorType ? { upstreamErrorType } : {}),
        metadata: {
            reason,
            limit_source: limitSource,
            ...(metaRemedyHint ? { remedy_hint: metaRemedyHint } : {}),
        },
        ...(retryAfter ? { retryAfter } : {}),
    };
    return new AppError(message, 502, 'VISION_OCR_INSUFFICIENT_CREDITS', details);
}
export function parseRetryAfterSecondsValue(retryAfterHeader) {
    if (!retryAfterHeader)
        return undefined;
    const trimmed = String(retryAfterHeader).trim();
    if (!trimmed)
        return undefined;
    if (/^\d+$/.test(trimmed)) {
        const secs = Number.parseInt(trimmed, 10);
        return secs > 0 ? secs : 1;
    }
    const parsedMs = Date.parse(trimmed);
    if (!Number.isNaN(parsedMs)) {
        const diffSec = Math.ceil((parsedMs - Date.now()) / 1000);
        return diffSec > 0 ? diffSec : 1;
    }
    return undefined;
}
export function buildUpstream429QuotaExceededError(rawBody, retryAfterHeader, reasonOverride) {
    let parsed = null;
    if (rawBody && rawBody.trim()) {
        try {
            parsed = JSON.parse(rawBody);
        }
        catch {
            parsed = null;
        }
    }
    const errObj = parsed?.error && typeof parsed.error === 'object'
        ? parsed.error
        : parsed && typeof parsed === 'object'
            ? parsed
            : {};
    const upstreamErrorCode = sanitizeSafeDiagnosticField(errObj?.code ?? parsed?.code, 64);
    const upstreamErrorType = sanitizeSafeDiagnosticField(errObj?.type ?? parsed?.type, 64);
    const retryAfter = sanitizeSafeDiagnosticField(retryAfterHeader, 64);
    const retryAfterSeconds = parseRetryAfterSecondsValue(retryAfterHeader);
    const waitNote = retryAfter
        ? ` Wait ${/^\d+$/.test(retryAfter) ? `${retryAfter}s` : retryAfter} before trying again.`
        : ' Wait for the free quota or rate-limit window to reset before trying again.';
    const message = `Vision OCR free-tier quota or rate limit exceeded (HTTP 429). Paid fallback is disabled (X-Free-Fallback: false) so no paid model was used.${waitNote}`;
    const details = {
        upstreamStatus: 429,
        quotaExhausted: true,
        paidFallbackDisabled: true,
        ...(upstreamErrorCode ? { upstreamErrorCode } : {}),
        ...(upstreamErrorType ? { upstreamErrorType } : {}),
        ...(retryAfter ? { retryAfter } : {}),
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
        metadata: {
            reason: reasonOverride || upstreamErrorCode || 'FREE_QUOTA_OR_RATE_LIMIT_EXCEEDED',
            limit_source: 'FREE_TIER_QUOTA',
            remedy_hint: 'Free quota exhausted; wait for RPM/daily reset (00:00 UTC) rather than switching to paid routing',
        },
    };
    return new AppError(message, 429, 'VISION_OCR_QUOTA_EXCEEDED', details);
}
export function buildSafeUpstreamHttpErrorMessage(status) {
    if (status === 401 || status === 403) {
        return `Vision OCR provider authentication failed (HTTP ${status}). Verify backend Vision OCR provider, base URL, and API key configuration.`;
    }
    if (status === 402) {
        return 'Vision OCR provider rejected the request due to a payment, available-credit, or spending-limit issue (HTTP 402).';
    }
    if (status === 429) {
        return 'Vision OCR free-tier quota or rate limit exceeded (HTTP 429). Paid fallback is disabled; wait before retrying.';
    }
    if (status === 408) {
        return 'Vision OCR provider request timed out (HTTP 408). Please try again shortly.';
    }
    if (status >= 500) {
        return `Vision OCR provider upstream service error (HTTP ${status}). Please try again shortly.`;
    }
    return `Vision OCR provider rejected the request (HTTP ${status}). Verify the configured model ID and document format.`;
}
function resolveFallbackModelsList(rawOverride, envValue, primaryModelId, apiBaseUrl) {
    const dedupeExcludingPrimary = (candidates) => {
        const seen = new Set();
        const primaryLower = primaryModelId.trim().toLowerCase();
        if (primaryLower)
            seen.add(primaryLower);
        const out = [];
        for (const candidate of candidates) {
            const trimmed = String(candidate || '').trim();
            if (!trimmed)
                continue;
            const lower = trimmed.toLowerCase();
            if (seen.has(lower))
                continue;
            seen.add(lower);
            out.push(trimmed);
        }
        return out;
    };
    if (rawOverride !== undefined) {
        return dedupeExcludingPrimary(rawOverride);
    }
    if (envValue !== undefined) {
        const trimmedEnv = envValue.trim();
        if (!trimmedEnv || /^(?:none|off|false|disabled)$/i.test(trimmedEnv)) {
            return [];
        }
        return dedupeExcludingPrimary(trimmedEnv.split(','));
    }
    // Only auto-fallback across same-host, free-tier-capable Google Gemini vision models.
    // Third-party providers (BazaarLink, OpenRouter, OpenAI, self-hosted Qwen) never silently switch models.
    if (isGoogleGeminiBaseUrl(apiBaseUrl)) {
        return dedupeExcludingPrimary([...DEFAULT_GOOGLE_GEMINI_FALLBACK_MODELS]);
    }
    return [];
}
function resolveThinkingLevel(overrideValue, envValue, apiBaseUrl, modelId) {
    const raw = overrideValue !== undefined
        ? String(overrideValue).trim().toLowerCase()
        : envValue !== undefined && envValue.trim() !== ''
            ? envValue.trim().toLowerCase()
            : '';
    if (raw && SUPPORTED_THINKING_LEVELS.has(raw)) {
        return raw;
    }
    if (isGoogleGeminiBaseUrl(apiBaseUrl) &&
        /^gemini-(?:helium|4-|3(?:\.\d+)?-)/i.test(String(modelId || '').trim())) {
        return 'low';
    }
    return undefined;
}
function sanitizeSafeBaseUrlForError(rawUrl) {
    const parsed = parseVisionBaseUrl(rawUrl);
    if (!parsed) {
        return sanitizeSafeDiagnosticField(rawUrl, 160) || '[INVALID_URL]';
    }
    const hasQuery = Boolean(parsed.search);
    const hasHash = Boolean(parsed.hash);
    const portPart = parsed.port ? `:${parsed.port}` : '';
    return sanitizeSafeDiagnosticField(`${parsed.protocol}//${parsed.hostname}${portPart}${parsed.pathname}${hasQuery ? '?[REDACTED]' : ''}${hasHash ? '#[REDACTED]' : ''}`, 200) || '[INVALID_URL]';
}
function parseValidatedBoundedNumber(envKey, overrideValue, envValue, options) {
    const hasOverride = overrideValue !== undefined;
    const rawEnv = envValue !== undefined ? String(envValue).trim() : '';
    const hasEnv = !hasOverride && rawEnv !== '';
    if (!hasOverride && !hasEnv) {
        return options.defaultValue;
    }
    const parsed = hasOverride ? Number(overrideValue) : Number(rawEnv);
    const failsPositive = options.minExclusive !== undefined && !(parsed > options.minExclusive);
    const failsMinInclusive = options.minInclusive !== undefined && !(parsed >= options.minInclusive);
    const failsInteger = Boolean(options.integer) && !Number.isInteger(parsed);
    if (!Number.isFinite(parsed) || failsPositive || failsMinInclusive || failsInteger) {
        const constraint = options.minExclusive !== undefined
            ? `> ${options.minExclusive}`
            : `>= ${options.minInclusive ?? 0}`;
        const kind = options.integer ? 'integer' : 'number';
        throw new AppError(`Invalid ${envKey} value. Expected a finite ${kind} ${constraint}.`, 503, 'VISION_OCR_CONFIGURATION_REQUIRED', { invalidFields: [envKey] });
    }
    const intOrFloat = options.integer ? Math.floor(parsed) : parsed;
    const lower = options.clampMin !== undefined ? Math.max(options.clampMin, intOrFloat) : intOrFloat;
    return options.clampMax !== undefined ? Math.min(options.clampMax, lower) : lower;
}
function getMissingGoogleGeminiEnvVars(config) {
    const missing = [];
    if (!config.apiBaseUrl || !config.apiBaseUrl.trim()) {
        missing.push('VISION_OCR_BASE_URL');
    }
    if (!config.apiKey || !config.apiKey.trim()) {
        missing.push('VISION_OCR_API_KEY');
    }
    const normalizedModel = String(config.modelId || '')
        .trim()
        .replace(/^models\//, '')
        .trim();
    if (!normalizedModel) {
        missing.push('VISION_OCR_MODEL_ID');
    }
    return missing;
}
export function resolveVisionOcrConfig(overrides) {
    const explicitProvider = overrides?.provider !== undefined
        ? String(overrides.provider).trim()
        : process.env.VISION_OCR_PROVIDER !== undefined
            ? String(process.env.VISION_OCR_PROVIDER).trim()
            : '';
    if (!explicitProvider) {
        throw new AppError('VISION_OCR_CONFIGURATION_REQUIRED: VISION_OCR_PROVIDER is required and must be explicitly configured. Supported values: GOOGLE_GEMINI, OPENAI, OPENAI_COMPATIBLE, QWEN_VL. No default provider fallback is allowed.', 503, 'VISION_OCR_CONFIGURATION_REQUIRED', { missingFields: ['VISION_OCR_PROVIDER'] });
    }
    const normalizedProvider = explicitProvider.toUpperCase();
    if (!SUPPORTED_VISION_PROVIDERS.has(normalizedProvider)) {
        const safeProvider = sanitizeSafeDiagnosticField(explicitProvider, 64) || '[INVALID]';
        throw new AppError(`VISION_OCR_CONFIGURATION_REQUIRED: Unsupported VISION_OCR_PROVIDER '${safeProvider}'. Supported values: GOOGLE_GEMINI, OPENAI, OPENAI_COMPATIBLE, QWEN_VL. For Google AI Studio native API, set VISION_OCR_PROVIDER=GOOGLE_GEMINI and VISION_OCR_BASE_URL=https://generativelanguage.googleapis.com/v1beta.`, 503, 'VISION_OCR_CONFIGURATION_REQUIRED', { invalidFields: ['VISION_OCR_PROVIDER'] });
    }
    const provider = normalizedProvider;
    const defaultBaseUrl = provider === 'OPENAI' ? 'https://api.openai.com/v1' : '';
    const rawBaseUrl = overrides?.apiBaseUrl !== undefined
        ? overrides.apiBaseUrl
        : process.env.VISION_OCR_BASE_URL !== undefined && process.env.VISION_OCR_BASE_URL.trim() !== ''
            ? process.env.VISION_OCR_BASE_URL
            : defaultBaseUrl;
    const apiBaseUrl = String(rawBaseUrl || '')
        .trim()
        .replace(/\/+$/, '');
    // Never fall back to OPENAI_API_KEY or GEMINI_API_KEY when VISION_OCR_API_KEY is missing.
    const apiKey = String(overrides?.apiKey !== undefined
        ? overrides.apiKey
        : process.env.VISION_OCR_API_KEY !== undefined
            ? process.env.VISION_OCR_API_KEY
            : '').trim();
    const defaultModel = provider === 'OPENAI'
        ? 'gpt-4.1-mini'
        : provider === 'QWEN_VL'
            ? 'Qwen/Qwen3-VL-8B-Instruct'
            : '';
    const rawModelId = overrides?.modelId !== undefined
        ? overrides.modelId
        : process.env.VISION_OCR_MODEL_ID !== undefined && process.env.VISION_OCR_MODEL_ID.trim() !== ''
            ? process.env.VISION_OCR_MODEL_ID
            : defaultModel;
    const modelId = String(rawModelId || '').trim();
    if (provider === 'GOOGLE_GEMINI') {
        const missingFields = getMissingGoogleGeminiEnvVars({ apiBaseUrl, apiKey, modelId });
        if (missingFields.length > 0) {
            throw new AppError(`VISION_OCR_CONFIGURATION_REQUIRED: GOOGLE_GEMINI requires explicit ${missingFields.join(', ')}. All of VISION_OCR_BASE_URL (https://generativelanguage.googleapis.com/v1beta), VISION_OCR_API_KEY, and VISION_OCR_MODEL_ID must be configured; no fallback to GEMINI_API_KEY, OPENAI_API_KEY, or another provider is permitted.`, 503, 'VISION_OCR_CONFIGURATION_REQUIRED', { provider: 'GOOGLE_GEMINI', missingFields });
        }
    }
    const timeoutMs = parseValidatedBoundedNumber('VISION_OCR_TIMEOUT_MS', overrides?.timeoutMs, process.env.VISION_OCR_TIMEOUT_MS, { defaultValue: 120000, minExclusive: 0 });
    const maxTokens = parseValidatedBoundedNumber('VISION_OCR_MAX_TOKENS', overrides?.maxTokens, process.env.VISION_OCR_MAX_TOKENS, {
        defaultValue: DEFAULT_VISION_OCR_MAX_TOKENS,
        minExclusive: 0,
        clampMin: MIN_VISION_OCR_MAX_TOKENS,
        clampMax: MAX_VISION_OCR_MAX_TOKENS,
        integer: true,
    });
    const maxFileBytes = parseValidatedBoundedNumber('VISION_OCR_MAX_FILE_BYTES', overrides?.maxFileBytes, process.env.VISION_OCR_MAX_FILE_BYTES, { defaultValue: 10 * 1024 * 1024, minExclusive: 0, integer: true });
    const maxRetries = parseValidatedBoundedNumber('VISION_OCR_MAX_RETRIES', overrides?.maxRetries, process.env.VISION_OCR_MAX_RETRIES, {
        defaultValue: DEFAULT_VISION_OCR_MAX_RETRIES,
        minInclusive: 0,
        clampMin: 0,
        clampMax: MAX_VISION_OCR_MAX_RETRIES,
        integer: true,
    });
    const rawRetryBaseDelayMs = overrides?.retryBaseDelayMs !== undefined && Number.isFinite(overrides.retryBaseDelayMs) && overrides.retryBaseDelayMs >= 0
        ? overrides.retryBaseDelayMs
        : DEFAULT_VISION_OCR_RETRY_BASE_DELAY_MS;
    const fallbackModels = resolveFallbackModelsList(overrides?.fallbackModels, process.env.VISION_OCR_FALLBACK_MODELS, modelId, apiBaseUrl);
    const thinkingLevel = resolveThinkingLevel(overrides?.thinkingLevel, process.env.VISION_OCR_THINKING_LEVEL, apiBaseUrl, modelId);
    return {
        provider,
        apiBaseUrl,
        apiKey,
        modelId,
        fallbackModels,
        ...(thinkingLevel ? { thinkingLevel } : {}),
        timeoutMs,
        maxTokens,
        maxFileBytes,
        maxRetries,
        retryBaseDelayMs: rawRetryBaseDelayMs,
    };
}
export function validateVisionOcrConfig(config) {
    if (!config.provider || !SUPPORTED_VISION_PROVIDERS.has(config.provider)) {
        const safeProvider = sanitizeSafeDiagnosticField(String(config.provider || ''), 64) || '[MISSING]';
        throw new AppError(`VISION_OCR_CONFIGURATION_REQUIRED: Unsupported or missing VISION_OCR_PROVIDER '${safeProvider}'. Supported values: GOOGLE_GEMINI, OPENAI, OPENAI_COMPATIBLE, QWEN_VL.`, 503, 'VISION_OCR_CONFIGURATION_REQUIRED', { missingFields: !config.provider ? ['VISION_OCR_PROVIDER'] : undefined });
    }
    if (config.provider === 'GOOGLE_GEMINI') {
        const missingFields = getMissingGoogleGeminiEnvVars(config);
        if (missingFields.length > 0) {
            throw new AppError(`VISION_OCR_CONFIGURATION_REQUIRED: GOOGLE_GEMINI requires explicit ${missingFields.join(', ')}. All of VISION_OCR_BASE_URL (https://generativelanguage.googleapis.com/v1beta), VISION_OCR_API_KEY, and VISION_OCR_MODEL_ID must be configured; no fallback to GEMINI_API_KEY, OPENAI_API_KEY, or another provider is permitted.`, 503, 'VISION_OCR_CONFIGURATION_REQUIRED', { provider: 'GOOGLE_GEMINI', missingFields });
        }
    }
    if (!config.apiBaseUrl) {
        throw new AppError(config.provider === 'OPENAI_COMPATIBLE'
            ? 'VISION_OCR_BASE_URL is not configured for OPENAI_COMPATIBLE Vision OCR provider (e.g. https://generativelanguage.googleapis.com/v1beta/openai for Google Gemini OpenAI-compatible mode or your explicit OpenAI-compatible provider URL).'
            : 'VISION_OCR_BASE_URL is not configured for the Vision OCR provider.', 503, 'VISION_OCR_NOT_CONFIGURED');
    }
    const parsedUrl = parseVisionBaseUrl(config.apiBaseUrl);
    if (!parsedUrl) {
        throw new AppError(`Invalid VISION_OCR_BASE_URL '${sanitizeSafeBaseUrlForError(config.apiBaseUrl)}'. Expected an http(s) URL.`, 503, 'VISION_OCR_INVALID_BASE_URL');
    }
    const openAiUrl = isOpenAiBaseUrl(config.apiBaseUrl);
    const openRouterUrl = isOpenRouterBaseUrl(config.apiBaseUrl);
    const bazaarLinkUrl = isBazaarLinkBaseUrl(config.apiBaseUrl);
    const googleGeminiUrl = isGoogleGeminiBaseUrl(config.apiBaseUrl);
    const googleGeminiNativeUrl = isExactGoogleGeminiNativeBaseUrl(config.apiBaseUrl);
    const googleGeminiOpenAiCompatUrl = isGoogleGeminiOpenAiCompatBaseUrl(config.apiBaseUrl);
    const safeBaseUrl = sanitizeSafeBaseUrlForError(config.apiBaseUrl);
    if (config.provider === 'OPENAI' && !openAiUrl) {
        throw new AppError(`Provider mismatch: VISION_OCR_PROVIDER=OPENAI cannot target '${safeBaseUrl}'. Use VISION_OCR_PROVIDER=OPENAI_COMPATIBLE for OpenAI-compatible endpoints, or VISION_OCR_PROVIDER=GOOGLE_GEMINI for native Gemini API.`, 503, 'VISION_OCR_PROVIDER_MISMATCH');
    }
    if (config.provider === 'GOOGLE_GEMINI') {
        if (!googleGeminiNativeUrl) {
            throw new AppError(`Provider mismatch: VISION_OCR_PROVIDER=GOOGLE_GEMINI requires the native Gemini base URL (https://generativelanguage.googleapis.com/v1beta), not '${safeBaseUrl}'. Use VISION_OCR_PROVIDER=OPENAI_COMPATIBLE for /v1beta/openai.`, 503, 'VISION_OCR_PROVIDER_MISMATCH');
        }
    }
    if (config.provider === 'OPENAI_COMPATIBLE' && googleGeminiUrl && !googleGeminiOpenAiCompatUrl) {
        throw new AppError(`Provider mismatch: VISION_OCR_PROVIDER=OPENAI_COMPATIBLE targeting Google Gemini requires '/v1beta/openai' (e.g. https://generativelanguage.googleapis.com/v1beta/openai), or switch to VISION_OCR_PROVIDER=GOOGLE_GEMINI for native generateContent.`, 503, 'VISION_OCR_PROVIDER_MISMATCH');
    }
    if (config.provider === 'OPENAI_COMPATIBLE' && openAiUrl) {
        throw new AppError('Provider mismatch: VISION_OCR_PROVIDER=OPENAI_COMPATIBLE cannot target api.openai.com. Use VISION_OCR_PROVIDER=OPENAI for direct OpenAI access.', 503, 'VISION_OCR_PROVIDER_MISMATCH');
    }
    if (config.provider === 'QWEN_VL' && (openAiUrl || openRouterUrl || bazaarLinkUrl || googleGeminiUrl)) {
        throw new AppError(`Provider mismatch: VISION_OCR_PROVIDER=QWEN_VL is for self-hosted Qwen VL endpoints and cannot target '${safeBaseUrl}'.`, 503, 'VISION_OCR_PROVIDER_MISMATCH');
    }
    // Never send an OpenRouter, BazaarLink, or Google AI Studio credential to a mismatched provider
    if (isGoogleGeminiApiKey(config.apiKey) && !googleGeminiUrl) {
        throw new AppError('Vision OCR provider/key mismatch: a Google AI Studio API key requires VISION_OCR_PROVIDER=GOOGLE_GEMINI (https://generativelanguage.googleapis.com/v1beta) or OPENAI_COMPATIBLE with https://generativelanguage.googleapis.com/v1beta/openai.', 503, 'VISION_OCR_PROVIDER_MISMATCH');
    }
    if (isBazaarLinkApiKey(config.apiKey) && !bazaarLinkUrl) {
        throw new AppError('Vision OCR provider/key mismatch: a BazaarLink API key requires VISION_OCR_PROVIDER=OPENAI_COMPATIBLE and VISION_OCR_BASE_URL=https://api.bazaarlink.ai/v1.', 503, 'VISION_OCR_PROVIDER_MISMATCH');
    }
    if (isOpenRouterApiKey(config.apiKey) && (config.provider === 'OPENAI' || config.provider === 'GOOGLE_GEMINI' || openAiUrl || bazaarLinkUrl || googleGeminiUrl)) {
        throw new AppError('Vision OCR provider/key mismatch: an OpenRouter API key cannot be sent to OpenAI, BazaarLink, or Google Gemini. Set VISION_OCR_PROVIDER=OPENAI_COMPATIBLE and VISION_OCR_BASE_URL=https://openrouter.ai/api/v1.', 503, 'VISION_OCR_PROVIDER_MISMATCH');
    }
    if (isOpenRouterApiKey(config.apiKey) && config.provider === 'QWEN_VL') {
        throw new AppError('Vision OCR provider/key mismatch: an OpenRouter API key requires VISION_OCR_PROVIDER=OPENAI_COMPATIBLE and VISION_OCR_BASE_URL=https://openrouter.ai/api/v1.', 503, 'VISION_OCR_PROVIDER_MISMATCH');
    }
    if (isDirectOpenAiApiKey(config.apiKey) && (openRouterUrl || bazaarLinkUrl || googleGeminiUrl)) {
        throw new AppError(`Vision OCR provider/key mismatch: an OpenAI API key cannot be used with ${bazaarLinkUrl ? 'BazaarLink (api.bazaarlink.ai)' : googleGeminiUrl ? 'Google Gemini (generativelanguage.googleapis.com)' : 'OpenRouter (openrouter.ai)'}. Configure the provider's VISION_OCR_API_KEY or switch VISION_OCR_PROVIDER=OPENAI.`, 503, 'VISION_OCR_PROVIDER_MISMATCH');
    }
    if (!config.apiKey && (config.provider === 'OPENAI' || config.provider === 'OPENAI_COMPATIBLE' || config.provider === 'GOOGLE_GEMINI')) {
        throw new AppError('VISION_OCR_API_KEY is not configured in backend environment secrets.', 503, 'VISION_OCR_CREDENTIALS_MISSING');
    }
    if (!config.modelId) {
        throw new AppError(config.provider === 'GOOGLE_GEMINI'
            ? 'VISION_OCR_MODEL_ID is not configured for GOOGLE_GEMINI provider.'
            : config.provider === 'OPENAI_COMPATIBLE'
                ? 'VISION_OCR_MODEL_ID is not configured for OPENAI_COMPATIBLE provider.'
                : 'VISION_OCR_MODEL_ID is not configured for the Vision OCR provider.', 503, 'VISION_OCR_NOT_CONFIGURED');
    }
    if (bazaarLinkUrl) {
        const normalizedModel = config.modelId.trim().toLowerCase();
        const safeModelId = sanitizeSafeDiagnosticField(config.modelId, 120) || '[INVALID]';
        if (normalizedModel === 'auto' || normalizedModel === 'auto:free') {
            throw new AppError(`VISION_OCR_MODEL_ID '${safeModelId}' is blocked on BazaarLink to prevent automatic paid routing or non-vision auto selection. Configure an explicit free vision model such as 'qwen/qwen3.7-flash'.`, 503, 'VISION_OCR_PAID_FALLBACK_BLOCKED');
        }
        if (!config.modelId.includes('/')) {
            throw new AppError(`Invalid VISION_OCR_MODEL_ID '${safeModelId}' for BazaarLink. Use a provider-qualified free vision model ID (e.g. qwen/qwen3.7-flash).`, 503, 'VISION_OCR_PROVIDER_MISMATCH');
        }
        for (const fbModel of config.fallbackModels || []) {
            const normFb = fbModel.trim().toLowerCase();
            const safeFbModel = sanitizeSafeDiagnosticField(fbModel, 120) || '[INVALID]';
            if (normFb === 'auto' || normFb === 'auto:free') {
                throw new AppError(`VISION_OCR_FALLBACK_MODELS entry '${safeFbModel}' is blocked on BazaarLink to prevent automatic paid routing.`, 503, 'VISION_OCR_PAID_FALLBACK_BLOCKED');
            }
            if (!fbModel.includes('/')) {
                throw new AppError(`Invalid VISION_OCR_FALLBACK_MODELS entry '${safeFbModel}' for BazaarLink. Use provider-qualified free vision model IDs.`, 503, 'VISION_OCR_PROVIDER_MISMATCH');
            }
        }
    }
    if (openRouterUrl && !config.modelId.includes('/')) {
        const safeModelId = sanitizeSafeDiagnosticField(config.modelId, 120) || '[INVALID]';
        throw new AppError(`Invalid VISION_OCR_MODEL_ID '${safeModelId}' for OpenRouter. OpenRouter requires a provider-qualified vision model ID supporting structured outputs (e.g. openai/gpt-4.1-mini).`, 503, 'VISION_OCR_PROVIDER_MISMATCH');
    }
    if (openRouterUrl) {
        for (const fbModel of config.fallbackModels || []) {
            if (!fbModel.includes('/')) {
                const safeFbModel = sanitizeSafeDiagnosticField(fbModel, 120) || '[INVALID]';
                throw new AppError(`Invalid VISION_OCR_FALLBACK_MODELS entry '${safeFbModel}' for OpenRouter. OpenRouter requires provider-qualified vision model IDs.`, 503, 'VISION_OCR_PROVIDER_MISMATCH');
            }
        }
    }
}
export function parseVisionOcrJsonContent(rawContent, meta) {
    const safeModelId = sanitizeSafeDiagnosticField(meta.modelId, 120);
    const contentLength = typeof rawContent === 'string' ? rawContent.length : 0;
    const finishReason = meta.finishReason ? sanitizeSafeDiagnosticField(meta.finishReason, 40) : null;
    const baseDiag = (extra = {}) => ({
        provider: meta.provider,
        ...(safeModelId ? { modelId: safeModelId } : {}),
        finishReason,
        contentLength,
        retryUsed: Boolean(meta.retryUsed),
        ...(meta.streamed !== undefined ? { streamed: meta.streamed } : {}),
        ...(meta.responseFormatUsed ? { responseFormatUsed: meta.responseFormatUsed } : {}),
        ...(meta.outputLayoutUsed ? { outputLayoutUsed: meta.outputLayoutUsed } : {}),
        ...(meta.maxTokensUsed !== undefined ? { maxTokensUsed: meta.maxTokensUsed } : {}),
        ...extra,
    });
    if (typeof rawContent !== 'string') {
        throw new AppError('Vision OCR provider returned an empty response payload.', 502, 'VISION_OCR_EMPTY_RESPONSE', baseDiag({ parseStage: 'precheck', truncated: false }));
    }
    // Strip UTF-8 BOM and surrounding whitespace cleanly
    const hadLeadingBom = /^\uFEFF/.test(rawContent);
    let normalized = rawContent.replace(/^\uFEFF/, '').trim();
    if (!normalized) {
        throw new AppError('Vision OCR provider returned an empty response payload.', 502, 'VISION_OCR_EMPTY_RESPONSE', baseDiag({ parseStage: 'precheck', truncated: false }));
    }
    // Strip closed leading reasoning blocks (e.g. <think>...</think>) before JSON without altering JSON body
    const beforeThinkStrip = normalized;
    normalized = normalized
        .replace(/^(?:<(?:think|reasoning|analysis)>[\s\S]*?<\/(?:think|reasoning|analysis)>\s*)+/i, '')
        .trim();
    if (!normalized) {
        throw new AppError('Vision OCR response contained only reasoning tokens without structured JSON output (likely truncated before completion).', 502, 'VISION_OCR_TRUNCATED_RESPONSE', baseDiag({ parseStage: 'reasoning_strip', truncated: true }));
    }
    let parseStage = normalized !== beforeThinkStrip ? 'stripped_reasoning' : hadLeadingBom ? 'bom_stripped_json' : 'direct_json';
    let normalizationUsed = hadLeadingBom || normalized !== rawContent.trim();
    // Check if entire string is wrapped in Markdown code fences, or contains closed Markdown fence(s)
    const fullFenceMatch = normalized.match(/^```(?:json|JSON)?\s*([\s\S]*?)\s*```$/);
    if (fullFenceMatch && typeof fullFenceMatch[1] === 'string') {
        normalized = fullFenceMatch[1].replace(/^\uFEFF/, '').trim();
        parseStage = 'fenced_json';
        normalizationUsed = true;
    }
    else if (/^```(?:json|JSON)?\s*/i.test(normalized) && !normalized.endsWith('```')) {
        // Open fence without closing backticks is a strong truncation signal when JSON fails to parse
        normalized = normalized.replace(/^```(?:json|JSON)?\s*/i, '').trim();
        parseStage = 'open_fenced_json';
        normalizationUsed = true;
    }
    const extractJsonErrorPosition = (err) => {
        const msg = String(err?.message || '');
        const match = msg.match(/\bposition\s+(\d+)\b/i);
        if (match && typeof match[1] === 'string') {
            const n = Number.parseInt(match[1], 10);
            return Number.isFinite(n) ? n : null;
        }
        return null;
    };
    // Stage 1: Direct JSON.parse on normalized payload
    try {
        const parsedRaw = JSON.parse(normalized);
        return { parsedRaw, parseStage, normalizationUsed, contentLength };
    }
    catch (directErr) {
        // Check Markdown code fences embedded inside surrounding explanatory prose (require exactly 1 closed fence)
        const closedFences = [...rawContent.replace(/^\uFEFF/, '').matchAll(/```(?:json|JSON)?\s*([\s\S]*?)\s*```/g)];
        const singleClosedFence = closedFences[0];
        if (closedFences.length === 1 && singleClosedFence && typeof singleClosedFence[1] === 'string') {
            const fencedBody = singleClosedFence[1].replace(/^\uFEFF/, '').trim();
            try {
                const parsedRaw = JSON.parse(fencedBody);
                return { parsedRaw, parseStage: 'fenced_json_extracted', normalizationUsed: true, contentLength };
            }
            catch {
                // Fall through to balanced scan / truncation classification
            }
        }
        else if (closedFences.length > 1) {
            throw new AppError('Vision OCR response contained multiple code-fenced JSON blocks and cannot be interpreted unambiguously.', 502, 'VISION_OCR_INVALID_JSON', baseDiag({
                parseStage: 'fenced_scan',
                normalizationUsed: true,
                truncated: false,
                ambiguityReason: 'MULTIPLE_FENCED_JSON_BLOCKS',
            }));
        }
        // Stage 2: Scan for complete balanced top-level JSON objects/arrays in surrounding prose
        const topLevelSpans = [];
        let depth = 0;
        let inString = false;
        let escaped = false;
        let currentStart = -1;
        for (let i = 0; i < normalized.length; i++) {
            const ch = normalized.charAt(i);
            if (inString) {
                if (escaped) {
                    escaped = false;
                }
                else if (ch === '\\') {
                    escaped = true;
                }
                else if (ch === '"') {
                    inString = false;
                }
                continue;
            }
            if (ch === '"') {
                if (depth > 0) {
                    inString = true;
                }
                continue;
            }
            if (depth === 0) {
                if (ch === '{' || ch === '[') {
                    currentStart = i;
                    depth = 1;
                }
            }
            else {
                if (ch === '{' || ch === '[') {
                    depth += 1;
                }
                else if (ch === '}' || ch === ']') {
                    depth -= 1;
                    if (depth === 0 && currentStart !== -1) {
                        topLevelSpans.push({ start: currentStart, end: i + 1 });
                        currentStart = -1;
                    }
                }
            }
        }
        // Unclosed root brace/bracket or finishReason === 'length' indicates truncated output
        const hasUnclosedRoot = depth > 0 || inString;
        if (finishReason === 'length' || (topLevelSpans.length === 0 && hasUnclosedRoot)) {
            const maxTokensNote = meta.maxTokensUsed !== undefined ? `, max_tokens=${meta.maxTokensUsed}` : '';
            throw new AppError(`Vision OCR response appears truncated before completing valid JSON (finish_reason=${finishReason || 'incomplete'}${maxTokensNote}). The rate chart may contain too many rows/columns for one extraction pass. Crop or split the chart into smaller sections, retry, or enter rows manually.`, 502, 'VISION_OCR_TRUNCATED_RESPONSE', baseDiag({
                parseStage,
                normalizationUsed,
                truncated: true,
                jsonErrorPosition: extractJsonErrorPosition(directErr),
            }));
        }
        if (topLevelSpans.length > 1) {
            throw new AppError('Vision OCR response contained multiple top-level JSON payloads and could not be matched safely.', 502, 'VISION_OCR_INVALID_JSON', baseDiag({
                parseStage: 'balanced_scan',
                normalizationUsed,
                truncated: false,
                ambiguityReason: 'MULTIPLE_TOP_LEVEL_JSON_PAYLOADS',
            }));
        }
        const singleSpan = topLevelSpans[0];
        if (topLevelSpans.length === 1 && singleSpan && !hasUnclosedRoot) {
            const slice = normalized.slice(singleSpan.start, singleSpan.end);
            try {
                const parsedRaw = JSON.parse(slice);
                return {
                    parsedRaw,
                    parseStage: 'extracted_single_object',
                    normalizationUsed: true,
                    contentLength,
                };
            }
            catch (sliceErr) {
                throw new AppError('Vision OCR response was not valid JSON conforming to the structured extraction schema.', 502, 'VISION_OCR_INVALID_JSON', baseDiag({
                    parseStage: 'extracted_single_object',
                    normalizationUsed: true,
                    truncated: false,
                    jsonErrorPosition: extractJsonErrorPosition(sliceErr),
                }));
            }
        }
        throw new AppError('Vision OCR response was not valid JSON conforming to the structured extraction schema.', 502, 'VISION_OCR_INVALID_JSON', baseDiag({
            parseStage,
            normalizationUsed,
            truncated: false,
            jsonErrorPosition: extractJsonErrorPosition(directErr),
        }));
    }
}
export class OpenAICompatibleVisionClient {
    name;
    fetchImpl;
    constructor(provider, fetchImpl = fetch) {
        this.name = provider;
        this.fetchImpl = fetchImpl;
    }
    async extractStructuredTable(params) {
        const { documentDataUrl, imageDataUrls, isPdf, fileName, prompt, config, responseFormatMode = 'json_schema', streamMode = true, outputLayout = 'rows', maxTokensOverride, omitReasoningOverrides = false, } = params;
        const resolvedMaxTokens = (() => {
            const raw = maxTokensOverride ?? config.maxTokens ?? DEFAULT_VISION_OCR_MAX_TOKENS;
            return Number.isFinite(raw) && raw > 0
                ? Math.min(MAX_VISION_OCR_MAX_TOKENS, Math.max(MIN_VISION_OCR_MAX_TOKENS, Math.floor(raw)))
                : DEFAULT_VISION_OCR_MAX_TOKENS;
        })();
        validateVisionOcrConfig(config);
        const useBazaarLink = isBazaarLinkBaseUrl(config.apiBaseUrl);
        const useOpenRouterOptions = isOpenRouterBaseUrl(config.apiBaseUrl);
        const userContent = [{ type: 'text', text: prompt }];
        if (Array.isArray(imageDataUrls) && imageDataUrls.length > 0) {
            for (const imageUrl of imageDataUrls) {
                userContent.push({
                    type: 'image_url',
                    image_url: {
                        url: imageUrl,
                        detail: 'high',
                    },
                });
            }
        }
        else if (isPdf) {
            if (useBazaarLink) {
                throw new AppError('Direct PDF file input is not supported on BazaarLink free vision models. Convert PDF pages to images server-side first.', 400, 'PDF_OCR_NOT_SUPPORTED');
            }
            userContent.push({
                type: 'file',
                file: {
                    filename: fileName || 'rate-chart.pdf',
                    file_data: documentDataUrl,
                },
            });
        }
        else {
            userContent.push({
                type: 'image_url',
                image_url: {
                    url: documentDataUrl,
                    detail: 'high',
                },
            });
        }
        const headers = {
            'Content-Type': 'application/json',
        };
        if (config.apiKey) {
            headers['Authorization'] = `Bearer ${config.apiKey}`;
        }
        if (useBazaarLink) {
            // Mandatory BazaarLink safeguard: never fall back from free quota to paid routing
            headers['X-Free-Fallback'] = 'false';
        }
        if (useOpenRouterOptions) {
            headers['X-Title'] = 'DFarm Smart Dairy';
        }
        const responseFormatPayload = responseFormatMode === 'json_object'
            ? { type: 'json_object' }
            : outputLayout === 'compact_matrix'
                ? {
                    type: 'json_schema',
                    json_schema: {
                        name: 'dfarm_rate_chart_compact_matrix',
                        strict: true,
                        schema: {
                            type: 'object',
                            additionalProperties: false,
                            properties: {
                                milkCategory: { type: ['string', 'null'], enum: ['COW', 'BUFFALO', null] },
                                axesMode: {
                                    type: ['string', 'null'],
                                    enum: ['FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE', null],
                                },
                                documentTitle: { type: ['string', 'null'] },
                                effectiveDate: { type: ['string', 'null'] },
                                warnings: { type: 'array', items: { type: 'string' } },
                                snfValues: { type: 'array', items: { type: ['number', 'null'] } },
                                fatRows: {
                                    type: 'array',
                                    items: {
                                        type: 'array',
                                        items: { type: ['number', 'null'] },
                                    },
                                },
                                cellNotes: {
                                    type: 'array',
                                    items: {
                                        type: 'object',
                                        additionalProperties: false,
                                        properties: {
                                            fat: { type: ['number', 'null'] },
                                            snf: { type: ['number', 'null'] },
                                            confidence: { type: ['number', 'null'] },
                                            rawText: { type: ['string', 'null'] },
                                        },
                                        required: ['fat', 'snf', 'confidence', 'rawText'],
                                    },
                                },
                            },
                            required: ['milkCategory', 'axesMode', 'documentTitle', 'effectiveDate', 'warnings', 'snfValues', 'fatRows', 'cellNotes'],
                        },
                    },
                }
                : params.allowCompactMatrixInRowsSchema
                    ? {
                        type: 'json_schema',
                        json_schema: {
                            name: 'dfarm_rate_chart_matrix',
                            strict: true,
                            schema: {
                                type: 'object',
                                additionalProperties: false,
                                properties: {
                                    milkCategory: { type: ['string', 'null'], enum: ['COW', 'BUFFALO', null] },
                                    axesMode: {
                                        type: ['string', 'null'],
                                        enum: ['FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE', null],
                                    },
                                    documentTitle: { type: ['string', 'null'] },
                                    effectiveDate: { type: ['string', 'null'] },
                                    warnings: { type: 'array', items: { type: 'string' } },
                                    snfValues: { type: ['array', 'null'], items: { type: ['number', 'null'] } },
                                    fatRows: {
                                        type: ['array', 'null'],
                                        items: {
                                            type: 'array',
                                            items: { type: ['number', 'null'] },
                                        },
                                    },
                                    cellNotes: {
                                        type: ['array', 'null'],
                                        items: {
                                            type: 'object',
                                            additionalProperties: false,
                                            properties: {
                                                fat: { type: ['number', 'null'] },
                                                snf: { type: ['number', 'null'] },
                                                confidence: { type: ['number', 'null'] },
                                                rawText: { type: ['string', 'null'] },
                                            },
                                            required: ['fat', 'snf', 'confidence', 'rawText'],
                                        },
                                    },
                                    rows: {
                                        type: ['array', 'null'],
                                        items: {
                                            type: 'object',
                                            additionalProperties: false,
                                            properties: {
                                                fat: { type: ['number', 'null'] },
                                                snf: { type: ['number', 'null'] },
                                                degree: { type: ['number', 'null'] },
                                                ratePerLiter: { type: ['number', 'null'] },
                                                confidence: { type: ['number', 'null'] },
                                                rawText: { type: ['string', 'null'] },
                                            },
                                            required: ['fat', 'snf', 'degree', 'ratePerLiter', 'confidence', 'rawText'],
                                        },
                                    },
                                },
                                required: [
                                    'milkCategory',
                                    'axesMode',
                                    'documentTitle',
                                    'effectiveDate',
                                    'warnings',
                                    'snfValues',
                                    'fatRows',
                                    'cellNotes',
                                    'rows',
                                ],
                            },
                        },
                    }
                    : {
                        type: 'json_schema',
                        json_schema: {
                            name: 'dfarm_rate_chart_matrix',
                            strict: true,
                            schema: {
                                type: 'object',
                                additionalProperties: false,
                                properties: {
                                    milkCategory: { type: ['string', 'null'], enum: ['COW', 'BUFFALO', null] },
                                    axesMode: {
                                        type: ['string', 'null'],
                                        enum: ['FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE', null],
                                    },
                                    documentTitle: { type: ['string', 'null'] },
                                    effectiveDate: { type: ['string', 'null'] },
                                    warnings: { type: 'array', items: { type: 'string' } },
                                    rows: {
                                        type: 'array',
                                        items: {
                                            type: 'object',
                                            additionalProperties: false,
                                            properties: {
                                                fat: { type: ['number', 'null'] },
                                                snf: { type: ['number', 'null'] },
                                                degree: { type: ['number', 'null'] },
                                                ratePerLiter: { type: ['number', 'null'] },
                                                confidence: { type: ['number', 'null'] },
                                                rawText: { type: ['string', 'null'] },
                                            },
                                            required: ['fat', 'snf', 'degree', 'ratePerLiter', 'confidence', 'rawText'],
                                        },
                                    },
                                },
                                required: ['milkCategory', 'axesMode', 'documentTitle', 'effectiveDate', 'warnings', 'rows'],
                            },
                        },
                    };
        const requestBody = {
            model: config.modelId,
            stream: streamMode,
            temperature: 0,
            max_tokens: resolvedMaxTokens,
            response_format: responseFormatPayload,
            messages: [
                {
                    role: 'system',
                    content: 'You are a deterministic dairy rate chart digitization extractor. Return ONLY exactly one compact minified top-level JSON object matching the schema (no indentation, no newlines, no Markdown). Never return a top-level JSON array. Never invent, interpolate, or smooth missing values—use null for unreadable values with low confidence and record a warning.',
                },
                {
                    role: 'user',
                    content: userContent,
                },
            ],
        };
        if (useOpenRouterOptions) {
            requestBody['provider'] = { require_parameters: true };
        }
        if (isGoogleGeminiOpenAiCompatBaseUrl(config.apiBaseUrl) &&
            !omitReasoningOverrides &&
            config.thinkingLevel &&
            config.thinkingLevel !== 'off') {
            // Lower default high thinking on Gemini 3/4/Helium models via the documented OpenAI-compat reasoning_effort field
            // to cut latency, token waste, and upstream HTTP 503 capacity pressure during structured table extraction.
            const effectiveEffort = config.thinkingLevel === 'minimal' && /^gemini-(?:helium|4-|3\.8)/i.test(config.modelId)
                ? 'low'
                : config.thinkingLevel;
            requestBody['reasoning_effort'] = effectiveEffort;
        }
        if (useBazaarLink &&
            !omitReasoningOverrides &&
            !/deepseek[-/]r1|:thinking$/i.test(config.modelId)) {
            // BazaarLink reasoning models such as qwen/qwen3.7-flash have reasoning.default_enabled=true.
            // Explicitly pass enabled:false alongside exclude:true so internal thinking generation is turned off (mandatory:false) instead of merely hidden.
            requestBody['include_reasoning'] = false;
            requestBody['reasoning'] = { enabled: false, exclude: true };
            if (/qwen/i.test(config.modelId)) {
                requestBody['enable_thinking'] = false;
            }
        }
        const controller = new AbortController();
        let timedOutByTimer = false;
        let cancelledByExternalSignal = Boolean(params.signal?.aborted);
        const onExternalAbort = () => {
            cancelledByExternalSignal = true;
            controller.abort();
        };
        if (params.signal) {
            if (params.signal.aborted) {
                throw new AppError('Vision OCR extraction was cancelled.', 499, 'VISION_OCR_CANCELLED', {
                    provider: config.provider,
                    modelId: sanitizeSafeDiagnosticField(config.modelId, 120),
                    failureLayer: 'CLIENT_CANCELLED',
                    retryable: true,
                });
            }
            params.signal.addEventListener('abort', onExternalAbort, { once: true });
        }
        const timer = setTimeout(() => {
            timedOutByTimer = true;
            controller.abort();
        }, config.timeoutMs);
        const providerStartedAt = Date.now();
        try {
            const endpoint = `${config.apiBaseUrl}/chat/completions`;
            const resp = await this.fetchImpl(endpoint, {
                method: 'POST',
                headers,
                body: JSON.stringify(requestBody),
                signal: controller.signal,
            });
            if (!resp.ok) {
                const providerDurationMs = Date.now() - providerStartedAt;
                const rawErrBody = await resp.text().catch(() => '');
                const retryAfterHeader = resp.headers?.get?.('retry-after') ?? null;
                if (resp.status === 402) {
                    const err402 = buildUpstream402InsufficientCreditsError(rawErrBody, retryAfterHeader);
                    const prevDetails = err402.details || {};
                    throw new AppError(err402.message, err402.statusCode, err402.code, {
                        ...prevDetails,
                        providerHttpStatus: 402,
                        providerDurationMs,
                        failureLayer: 'PROVIDER_CREDITS',
                        retryable: false,
                    });
                }
                if (resp.status === 429) {
                    const err429 = buildUpstream429QuotaExceededError(rawErrBody, retryAfterHeader);
                    const prevDetails = err429.details || {};
                    throw new AppError(err429.message, err429.statusCode, err429.code, {
                        ...prevDetails,
                        providerHttpStatus: 429,
                        providerDurationMs,
                        failureLayer: 'PROVIDER_QUOTA',
                        retryable: false,
                    });
                }
                const isAuthStatus = resp.status === 401 || resp.status === 403;
                const isTimeoutStatus = resp.status === 408;
                const isServerErr = resp.status >= 500;
                const isTransientRetryable = isServerErr || isTimeoutStatus;
                const mappedStatus = isAuthStatus || isServerErr ? 502 : isTimeoutStatus ? 504 : 400;
                const upstreamInfo = extractSafeUpstreamErrorInfo(rawErrBody, resp.statusText);
                const retryAfter = sanitizeSafeDiagnosticField(retryAfterHeader, 64);
                const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
                const retryAfterSeconds = retryAfterMs !== undefined ? Math.max(1, Math.ceil(retryAfterMs / 1000)) : undefined;
                throw new AppError(buildSafeUpstreamHttpErrorMessage(resp.status), mappedStatus, 'VISION_OCR_PROVIDER_ERROR', {
                    provider: config.provider,
                    providerHost: getSafeProviderHost(config.apiBaseUrl),
                    modelId: sanitizeSafeDiagnosticField(config.modelId, 120),
                    upstreamStatus: resp.status,
                    providerHttpStatus: resp.status,
                    providerDurationMs,
                    streamed: streamMode,
                    responseFormatUsed: responseFormatMode,
                    outputLayoutUsed: outputLayout,
                    maxTokensUsed: resolvedMaxTokens,
                    authError: isAuthStatus,
                    ...(upstreamInfo.upstreamErrorCode ? { upstreamErrorCode: upstreamInfo.upstreamErrorCode } : {}),
                    ...(upstreamInfo.upstreamErrorType ? { upstreamErrorType: upstreamInfo.upstreamErrorType } : {}),
                    ...(!isAuthStatus && upstreamInfo.upstreamErrorMessage
                        ? { upstreamErrorMessage: upstreamInfo.upstreamErrorMessage }
                        : {}),
                    ...(retryAfter ? { retryAfter } : {}),
                    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
                    failureLayer: isAuthStatus
                        ? 'PROVIDER_AUTH'
                        : isTimeoutStatus
                            ? 'PROVIDER_TIMEOUT'
                            : isServerErr
                                ? 'PROVIDER_UPSTREAM_5XX'
                                : 'PROVIDER_BAD_REQUEST',
                    retryable: isTransientRetryable,
                });
            }
            if (useBazaarLink) {
                const degradedFallback = resp.headers?.get?.('x-bl-free-fallback');
                if (degradedFallback && degradedFallback.trim() !== '') {
                    throw buildUpstream429QuotaExceededError('', resp.headers?.get?.('retry-after') ?? null, `PAID_FALLBACK_DETECTED_${degradedFallback.trim().toUpperCase()}`);
                }
            }
            const contentType = String(resp.headers?.get?.('content-type') || '').toLowerCase();
            if (contentType.includes('text/event-stream') && resp.body) {
                const sseRes = await this.readSseCompletionStream(resp.body, config.modelId, controller.signal, {
                    provider: config.provider,
                    providerHost: getSafeProviderHost(config.apiBaseUrl),
                    responseFormatUsed: responseFormatMode,
                    outputLayoutUsed: outputLayout,
                    maxTokensUsed: resolvedMaxTokens,
                    providerStartedAt,
                });
                return {
                    ...sseRes,
                    provider: config.provider,
                    streamed: true,
                    responseFormatUsed: responseFormatMode,
                    outputLayoutUsed: outputLayout,
                    maxTokensUsed: resolvedMaxTokens,
                    providerDurationMs: Date.now() - providerStartedAt,
                    providerHttpStatus: resp.status,
                };
            }
            const json = await resp.json();
            const firstChoice = json?.choices?.[0];
            const rawChoiceContent = firstChoice?.message?.content;
            const finishReason = typeof firstChoice?.finish_reason === 'string' && firstChoice.finish_reason.trim()
                ? firstChoice.finish_reason.trim()
                : null;
            const extractedText = Array.isArray(rawChoiceContent)
                ? rawChoiceContent
                    .map((part) => typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : '')
                    .join('')
                : rawChoiceContent;
            if (typeof extractedText !== 'string' || !extractedText.trim()) {
                const providerDurationMs = Date.now() - providerStartedAt;
                if (finishReason === 'length') {
                    throw new AppError(`Vision OCR response was truncated at max_tokens=${resolvedMaxTokens} before producing JSON content (finish_reason=length). Crop the image into smaller FAT/SNF sections, retry, or enter rows manually.`, 502, 'VISION_OCR_TRUNCATED_RESPONSE', {
                        provider: config.provider,
                        modelId: sanitizeSafeDiagnosticField(json?.model || config.modelId, 120),
                        finishReason,
                        contentLength: 0,
                        truncated: true,
                        streamed: false,
                        responseFormatUsed: responseFormatMode,
                        outputLayoutUsed: outputLayout,
                        maxTokensUsed: resolvedMaxTokens,
                        providerDurationMs,
                        providerHttpStatus: resp.status,
                        failureLayer: 'RESPONSE_TRUNCATED',
                        retryable: true,
                    });
                }
                throw new AppError('Vision OCR provider returned an empty response payload.', 502, 'VISION_OCR_EMPTY_RESPONSE', {
                    provider: config.provider,
                    modelId: sanitizeSafeDiagnosticField(json?.model || config.modelId, 120),
                    finishReason,
                    contentLength: 0,
                    streamed: false,
                    responseFormatUsed: responseFormatMode,
                    outputLayoutUsed: outputLayout,
                    maxTokensUsed: resolvedMaxTokens,
                    providerDurationMs,
                    providerHttpStatus: resp.status,
                    failureLayer: 'RESPONSE_EMPTY',
                    retryable: true,
                });
            }
            return {
                rawContent: extractedText,
                modelId: json?.model || config.modelId,
                finishReason,
                provider: config.provider,
                streamed: false,
                responseFormatUsed: responseFormatMode,
                outputLayoutUsed: outputLayout,
                maxTokensUsed: resolvedMaxTokens,
                providerDurationMs: Date.now() - providerStartedAt,
                providerHttpStatus: resp.status,
            };
        }
        catch (err) {
            if (err instanceof AppError)
                throw err;
            const providerDurationMs = Date.now() - providerStartedAt;
            if (cancelledByExternalSignal && !timedOutByTimer) {
                throw new AppError('Vision OCR extraction was cancelled.', 499, 'VISION_OCR_CANCELLED', {
                    provider: config.provider,
                    modelId: sanitizeSafeDiagnosticField(config.modelId, 120),
                    providerDurationMs,
                    failureLayer: 'CLIENT_CANCELLED',
                    retryable: true,
                });
            }
            if (err?.name === 'AbortError' || timedOutByTimer) {
                throw new AppError(`Vision OCR extraction timed out after ${config.timeoutMs}ms`, 504, 'VISION_OCR_TIMEOUT', {
                    provider: config.provider,
                    modelId: sanitizeSafeDiagnosticField(config.modelId, 120),
                    providerDurationMs,
                    timeoutLayer: 'PROVIDER_HTTP_TIMEOUT',
                    failureLayer: 'PROVIDER_TIMEOUT',
                    retryable: true,
                });
            }
            const causeCode = String(err?.cause?.code || err?.code || '').toUpperCase();
            const rawMsg = String(err?.message || 'network error');
            const isDns = causeCode === 'ENOTFOUND' || causeCode === 'EAI_AGAIN' || /getaddrinfo|enotfound/i.test(rawMsg);
            const isSocketTimeout = causeCode === 'ETIMEDOUT' ||
                causeCode === 'UND_ERR_CONNECT_TIMEOUT' ||
                causeCode === 'UND_ERR_HEADERS_TIMEOUT' ||
                causeCode === 'UND_ERR_BODY_TIMEOUT' ||
                /timed\s*out/i.test(rawMsg);
            const isConnReset = causeCode === 'ECONNRESET' ||
                causeCode === 'ECONNREFUSED' ||
                causeCode === 'EPIPE' ||
                causeCode === 'UND_ERR_SOCKET' ||
                /econnreset|socket hang up|econnrefused/i.test(rawMsg);
            if (isSocketTimeout) {
                throw new AppError(`Vision OCR provider socket timed out after ${providerDurationMs}ms`, 504, 'VISION_OCR_TIMEOUT', {
                    provider: config.provider,
                    modelId: sanitizeSafeDiagnosticField(config.modelId, 120),
                    providerDurationMs,
                    timeoutLayer: 'PROVIDER_SOCKET_TIMEOUT',
                    failureLayer: 'PROVIDER_SOCKET_TIMEOUT',
                    causeCode: causeCode || undefined,
                    retryable: true,
                });
            }
            const safeErrMessage = sanitizeUpstreamErrorText(rawMsg);
            throw new AppError(`Vision OCR request failed: ${safeErrMessage || 'network error'}`, 502, 'VISION_OCR_REQUEST_FAILED', {
                provider: config.provider,
                providerHost: getSafeProviderHost(config.apiBaseUrl),
                modelId: sanitizeSafeDiagnosticField(config.modelId, 120),
                providerDurationMs,
                streamed: streamMode,
                responseFormatUsed: responseFormatMode,
                outputLayoutUsed: outputLayout,
                maxTokensUsed: resolvedMaxTokens,
                failureLayer: isDns ? 'PROVIDER_DNS' : isConnReset ? 'PROVIDER_CONNECTION_RESET' : 'PROVIDER_NETWORK',
                causeCode: causeCode || undefined,
                retryable: true,
            });
        }
        finally {
            clearTimeout(timer);
            if (params.signal) {
                params.signal.removeEventListener('abort', onExternalAbort);
            }
        }
    }
    async readSseCompletionStream(body, fallbackModelId, signal, meta) {
        const reader = body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        const contentChunks = [];
        let resolvedModelId = fallbackModelId;
        let resolvedFinishReason = null;
        const onAbort = () => {
            void reader.cancel().catch(() => { });
        };
        if (signal) {
            if (signal.aborted) {
                onAbort();
                const abortErr = new Error('The operation was aborted.');
                abortErr.name = 'AbortError';
                throw abortErr;
            }
            signal.addEventListener('abort', onAbort, { once: true });
        }
        const processLine = (rawLine) => {
            const line = rawLine.trim();
            if (!line || line.startsWith(':')) {
                return;
            }
            if (!line.startsWith('data:')) {
                return;
            }
            const dataStr = line.slice(5).trim();
            if (!dataStr || dataStr === '[DONE]') {
                return;
            }
            let parsed;
            try {
                parsed = JSON.parse(dataStr);
            }
            catch {
                return;
            }
            if (parsed?.error) {
                const upstreamCode = Number(parsed.error?.code);
                const upstreamCodeStr = String(parsed.error?.code || '').toLowerCase();
                const upstreamTypeStr = String(parsed.error?.type || '').toLowerCase();
                if (upstreamCode === 402 || upstreamCodeStr === 'insufficient_credits' || upstreamCodeStr === 'spend_limit_exceeded') {
                    throw buildUpstream402InsufficientCreditsError(JSON.stringify(parsed));
                }
                if (upstreamCode === 429 ||
                    upstreamCodeStr === 'tier_rpm_limit_exceeded' ||
                    upstreamCodeStr === 'rate_limit_exceeded' ||
                    upstreamTypeStr === 'rate_limit_exceeded') {
                    throw buildUpstream429QuotaExceededError(JSON.stringify(parsed));
                }
                const rawErrStr = JSON.stringify(parsed);
                const upstreamInfo = extractSafeUpstreamErrorInfo(rawErrStr);
                const statusForMsg = Number.isFinite(upstreamCode) && upstreamCode >= 400 && upstreamCode <= 599 ? upstreamCode : 502;
                const isAuthStatus = statusForMsg === 401 || statusForMsg === 403;
                const isTimeoutStatus = statusForMsg === 408;
                const isServerErr = statusForMsg >= 500;
                const isTransientRetryable = isServerErr || isTimeoutStatus;
                throw new AppError(buildSafeUpstreamHttpErrorMessage(statusForMsg), isTimeoutStatus ? 504 : isAuthStatus || isServerErr ? 502 : 400, 'VISION_OCR_PROVIDER_ERROR', {
                    provider: meta?.provider ?? this.name,
                    providerHost: meta?.providerHost ?? null,
                    modelId: sanitizeSafeDiagnosticField(resolvedModelId, 120),
                    upstreamStatus: statusForMsg,
                    providerHttpStatus: statusForMsg,
                    providerDurationMs: meta ? Date.now() - meta.providerStartedAt : undefined,
                    streamed: true,
                    fromSseStream: true,
                    responseFormatUsed: meta?.responseFormatUsed,
                    outputLayoutUsed: meta?.outputLayoutUsed,
                    maxTokensUsed: meta?.maxTokensUsed,
                    authError: isAuthStatus,
                    ...(upstreamInfo.upstreamErrorCode ? { upstreamErrorCode: upstreamInfo.upstreamErrorCode } : {}),
                    ...(upstreamInfo.upstreamErrorType ? { upstreamErrorType: upstreamInfo.upstreamErrorType } : {}),
                    ...(!isAuthStatus && upstreamInfo.upstreamErrorMessage
                        ? { upstreamErrorMessage: upstreamInfo.upstreamErrorMessage }
                        : {}),
                    failureLayer: isAuthStatus
                        ? 'PROVIDER_AUTH'
                        : isTimeoutStatus
                            ? 'PROVIDER_TIMEOUT'
                            : isServerErr
                                ? 'PROVIDER_UPSTREAM_5XX'
                                : 'PROVIDER_BAD_REQUEST',
                    retryable: isTransientRetryable,
                });
            }
            if (typeof parsed?.model === 'string' && parsed.model.trim()) {
                resolvedModelId = parsed.model.trim();
            }
            const chunkFinishReason = parsed?.choices?.[0]?.finish_reason;
            if (typeof chunkFinishReason === 'string' && chunkFinishReason.trim()) {
                resolvedFinishReason = chunkFinishReason.trim();
            }
            const deltaContent = parsed?.choices?.[0]?.delta?.content ?? parsed?.choices?.[0]?.message?.content;
            if (typeof deltaContent === 'string' && deltaContent.length > 0) {
                contentChunks.push(deltaContent);
            }
            else if (Array.isArray(deltaContent)) {
                const joined = deltaContent
                    .map((part) => typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : '')
                    .join('');
                if (joined.length > 0) {
                    contentChunks.push(joined);
                }
            }
        };
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (signal?.aborted) {
                    const abortErr = new Error('The operation was aborted.');
                    abortErr.name = 'AbortError';
                    throw abortErr;
                }
                if (done)
                    break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split(/\r?\n/);
                buffer = lines.pop() ?? '';
                for (const line of lines) {
                    processLine(line);
                }
            }
            buffer += decoder.decode();
            if (buffer.trim()) {
                for (const line of buffer.split(/\r?\n/)) {
                    processLine(line);
                }
            }
        }
        finally {
            signal?.removeEventListener('abort', onAbort);
            reader.releaseLock();
        }
        const rawContent = contentChunks.join('');
        if (!rawContent.trim()) {
            if (resolvedFinishReason === 'length') {
                throw new AppError('Vision OCR stream ended with finish_reason=length before emitting JSON content (likely exhausted tokens during reasoning). Crop the image into smaller sections, retry, or enter rows manually.', 502, 'VISION_OCR_TRUNCATED_RESPONSE', {
                    modelId: sanitizeSafeDiagnosticField(resolvedModelId, 120),
                    finishReason: resolvedFinishReason,
                    contentLength: 0,
                    truncated: true,
                    streamed: true,
                });
            }
            throw new AppError('Vision OCR provider returned an empty response payload.', 502, 'VISION_OCR_EMPTY_RESPONSE', {
                modelId: sanitizeSafeDiagnosticField(resolvedModelId, 120),
                finishReason: resolvedFinishReason,
                contentLength: 0,
                streamed: true,
            });
        }
        return {
            rawContent,
            modelId: resolvedModelId,
            finishReason: resolvedFinishReason,
            streamed: true,
        };
    }
}
function parseDataUrlInlinePart(dataUrl, fallbackMimeType = 'image/jpeg') {
    const match = String(dataUrl || '').match(/^data:([^;]+);base64,([\s\S]+)$/);
    if (match && typeof match[1] === 'string' && typeof match[2] === 'string') {
        const normalizedMime = match[1].trim().toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].trim().toLowerCase();
        return {
            inline_data: {
                mime_type: normalizedMime,
                data: match[2].replace(/\s+/g, ''),
            },
        };
    }
    return {
        inline_data: {
            mime_type: fallbackMimeType,
            data: String(dataUrl || '').replace(/\s+/g, ''),
        },
    };
}
const GEMINI_BLOCKED_FINISH_REASONS = new Set([
    'SAFETY',
    'RECITATION',
    'PROHIBITED_CONTENT',
    'BLOCKLIST',
    'SPII',
    'IMAGE_SAFETY',
    'IMAGE_PROHIBITED_CONTENT',
    'PUP_LIMITED_DISABLED',
]);
function buildGeminiResponseSchema(outputLayout, allowCompactMatrixInRowsSchema) {
    const cellNoteItemSchema = {
        type: 'OBJECT',
        properties: {
            fat: { type: 'NUMBER', nullable: true },
            snf: { type: 'NUMBER', nullable: true },
            confidence: { type: 'NUMBER', nullable: true },
            rawText: { type: 'STRING', nullable: true },
        },
        required: ['fat', 'snf', 'confidence', 'rawText'],
    };
    const rowItemSchema = {
        type: 'OBJECT',
        properties: {
            fat: { type: 'NUMBER', nullable: true },
            snf: { type: 'NUMBER', nullable: true },
            degree: { type: 'NUMBER', nullable: true },
            ratePerLiter: { type: 'NUMBER', nullable: true },
            confidence: { type: 'NUMBER', nullable: true },
            rawText: { type: 'STRING', nullable: true },
        },
        required: ['fat', 'snf', 'degree', 'ratePerLiter', 'confidence', 'rawText'],
    };
    if (outputLayout === 'compact_matrix') {
        return {
            type: 'OBJECT',
            properties: {
                milkCategory: { type: 'STRING', enum: ['COW', 'BUFFALO'], nullable: true },
                axesMode: { type: 'STRING', enum: ['FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE'], nullable: true },
                documentTitle: { type: 'STRING', nullable: true },
                effectiveDate: { type: 'STRING', nullable: true },
                warnings: { type: 'ARRAY', items: { type: 'STRING' } },
                snfValues: { type: 'ARRAY', items: { type: 'NUMBER', nullable: true } },
                fatRows: {
                    type: 'ARRAY',
                    items: {
                        type: 'ARRAY',
                        items: { type: 'NUMBER', nullable: true },
                    },
                },
                cellNotes: { type: 'ARRAY', items: cellNoteItemSchema },
            },
            required: ['milkCategory', 'axesMode', 'documentTitle', 'effectiveDate', 'warnings', 'snfValues', 'fatRows', 'cellNotes'],
            propertyOrdering: ['milkCategory', 'axesMode', 'documentTitle', 'effectiveDate', 'warnings', 'snfValues', 'fatRows', 'cellNotes'],
        };
    }
    if (allowCompactMatrixInRowsSchema) {
        return {
            type: 'OBJECT',
            properties: {
                milkCategory: { type: 'STRING', enum: ['COW', 'BUFFALO'], nullable: true },
                axesMode: { type: 'STRING', enum: ['FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE'], nullable: true },
                documentTitle: { type: 'STRING', nullable: true },
                effectiveDate: { type: 'STRING', nullable: true },
                warnings: { type: 'ARRAY', items: { type: 'STRING' } },
                snfValues: { type: 'ARRAY', nullable: true, items: { type: 'NUMBER', nullable: true } },
                fatRows: {
                    type: 'ARRAY',
                    nullable: true,
                    items: {
                        type: 'ARRAY',
                        items: { type: 'NUMBER', nullable: true },
                    },
                },
                cellNotes: { type: 'ARRAY', nullable: true, items: cellNoteItemSchema },
                rows: { type: 'ARRAY', nullable: true, items: rowItemSchema },
            },
            required: ['milkCategory', 'axesMode', 'documentTitle', 'effectiveDate', 'warnings', 'snfValues', 'fatRows', 'cellNotes', 'rows'],
            propertyOrdering: ['milkCategory', 'axesMode', 'documentTitle', 'effectiveDate', 'warnings', 'snfValues', 'fatRows', 'cellNotes', 'rows'],
        };
    }
    return {
        type: 'OBJECT',
        properties: {
            milkCategory: { type: 'STRING', enum: ['COW', 'BUFFALO'], nullable: true },
            axesMode: { type: 'STRING', enum: ['FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE'], nullable: true },
            documentTitle: { type: 'STRING', nullable: true },
            effectiveDate: { type: 'STRING', nullable: true },
            warnings: { type: 'ARRAY', items: { type: 'STRING' } },
            rows: { type: 'ARRAY', items: rowItemSchema },
        },
        required: ['milkCategory', 'axesMode', 'documentTitle', 'effectiveDate', 'warnings', 'rows'],
        propertyOrdering: ['milkCategory', 'axesMode', 'documentTitle', 'effectiveDate', 'warnings', 'rows'],
    };
}
export class GoogleGeminiVisionClient {
    name = 'GOOGLE_GEMINI';
    fetchImpl;
    constructor(fetchImpl = fetch) {
        this.fetchImpl = fetchImpl;
    }
    async extractStructuredTable(params) {
        const { documentDataUrl, imageDataUrls, prompt, config, outputLayout = 'rows', maxTokensOverride, } = params;
        validateVisionOcrConfig(config);
        const resolvedMaxTokens = (() => {
            const raw = maxTokensOverride ?? config.maxTokens ?? DEFAULT_VISION_OCR_MAX_TOKENS;
            return Number.isFinite(raw) && raw > 0
                ? Math.min(MAX_VISION_OCR_MAX_TOKENS, Math.max(MIN_VISION_OCR_MAX_TOKENS, Math.floor(raw)))
                : DEFAULT_VISION_OCR_MAX_TOKENS;
        })();
        const providerHost = getSafeProviderHost(config.apiBaseUrl);
        const modelPath = encodeURIComponent(config.modelId.replace(/^models\//, ''));
        const endpoint = `${config.apiBaseUrl}/models/${modelPath}:generateContent`;
        const parts = [];
        if (Array.isArray(imageDataUrls) && imageDataUrls.length > 0) {
            for (const imageUrl of imageDataUrls) {
                parts.push(parseDataUrlInlinePart(imageUrl, 'image/png'));
            }
        }
        else {
            parts.push(parseDataUrlInlinePart(documentDataUrl, params.isPdf ? 'application/pdf' : 'image/jpeg'));
        }
        parts.push({ text: prompt });
        const requestBody = {
            systemInstruction: {
                parts: [
                    {
                        text: 'You are a deterministic dairy rate chart digitization extractor. Return ONLY exactly one compact minified top-level JSON object matching the schema (no indentation, no newlines, no Markdown). Never return a top-level JSON array. Never invent, interpolate, or smooth missing values—use null for unreadable values with low confidence and record a warning.',
                    },
                ],
            },
            contents: [
                {
                    role: 'user',
                    parts,
                },
            ],
            generationConfig: {
                temperature: 0,
                maxOutputTokens: resolvedMaxTokens,
                responseMimeType: 'application/json',
                responseSchema: buildGeminiResponseSchema(outputLayout, params.allowCompactMatrixInRowsSchema),
            },
        };
        const headers = {
            'Content-Type': 'application/json',
            'x-goog-api-key': config.apiKey,
        };
        const controller = new AbortController();
        let timedOutByTimer = false;
        let cancelledByExternalSignal = Boolean(params.signal?.aborted);
        const onExternalAbort = () => {
            cancelledByExternalSignal = true;
            controller.abort();
        };
        if (params.signal) {
            if (params.signal.aborted) {
                throw new AppError('Vision OCR extraction was cancelled.', 499, 'VISION_OCR_CANCELLED', {
                    provider: config.provider,
                    providerHost,
                    modelId: sanitizeSafeDiagnosticField(config.modelId, 120),
                    failureLayer: 'CLIENT_CANCELLED',
                    retryable: true,
                });
            }
            params.signal.addEventListener('abort', onExternalAbort, { once: true });
        }
        const timer = setTimeout(() => {
            timedOutByTimer = true;
            controller.abort();
        }, config.timeoutMs);
        const providerStartedAt = Date.now();
        try {
            const resp = await this.fetchImpl(endpoint, {
                method: 'POST',
                headers,
                body: JSON.stringify(requestBody),
                signal: controller.signal,
            });
            if (!resp.ok) {
                const providerDurationMs = Date.now() - providerStartedAt;
                const rawErrBody = await resp.text().catch(() => '');
                const retryAfterHeader = resp.headers?.get?.('retry-after') ?? null;
                if (resp.status === 402) {
                    const err402 = buildUpstream402InsufficientCreditsError(rawErrBody, retryAfterHeader);
                    const prevDetails = err402.details || {};
                    throw new AppError(err402.message, err402.statusCode, err402.code, {
                        ...prevDetails,
                        provider: config.provider,
                        providerHost,
                        modelId: sanitizeSafeDiagnosticField(config.modelId, 120),
                        providerHttpStatus: 402,
                        providerDurationMs,
                        streamed: false,
                        responseFormatUsed: 'json_object',
                        outputLayoutUsed: outputLayout,
                        maxTokensUsed: resolvedMaxTokens,
                        failureLayer: 'PROVIDER_CREDITS',
                        retryable: false,
                    });
                }
                if (resp.status === 429) {
                    const err429 = buildUpstream429QuotaExceededError(rawErrBody, retryAfterHeader);
                    const prevDetails = err429.details || {};
                    throw new AppError(err429.message, err429.statusCode, err429.code, {
                        ...prevDetails,
                        provider: config.provider,
                        providerHost,
                        modelId: sanitizeSafeDiagnosticField(config.modelId, 120),
                        providerHttpStatus: 429,
                        providerDurationMs,
                        streamed: false,
                        responseFormatUsed: 'json_object',
                        outputLayoutUsed: outputLayout,
                        maxTokensUsed: resolvedMaxTokens,
                        failureLayer: 'PROVIDER_QUOTA',
                        retryable: false,
                    });
                }
                const isAuthStatus = resp.status === 401 || resp.status === 403;
                const isTimeoutStatus = resp.status === 408;
                const isServerErr = resp.status >= 500;
                const isTransientRetryable = isServerErr || isTimeoutStatus;
                const mappedStatus = isAuthStatus || isServerErr ? 502 : isTimeoutStatus ? 504 : 400;
                const upstreamInfo = extractSafeUpstreamErrorInfo(rawErrBody, resp.statusText);
                const retryAfter = sanitizeSafeDiagnosticField(retryAfterHeader, 64);
                const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
                const retryAfterSeconds = retryAfterMs !== undefined ? Math.max(1, Math.ceil(retryAfterMs / 1000)) : undefined;
                throw new AppError(buildSafeUpstreamHttpErrorMessage(resp.status), mappedStatus, 'VISION_OCR_PROVIDER_ERROR', {
                    provider: config.provider,
                    providerHost,
                    modelId: sanitizeSafeDiagnosticField(config.modelId, 120),
                    upstreamStatus: resp.status,
                    providerHttpStatus: resp.status,
                    providerDurationMs,
                    streamed: false,
                    responseFormatUsed: 'json_object',
                    outputLayoutUsed: outputLayout,
                    maxTokensUsed: resolvedMaxTokens,
                    authError: isAuthStatus,
                    ...(upstreamInfo.upstreamErrorCode ? { upstreamErrorCode: upstreamInfo.upstreamErrorCode } : {}),
                    ...(upstreamInfo.upstreamErrorType ? { upstreamErrorType: upstreamInfo.upstreamErrorType } : {}),
                    ...(!isAuthStatus && upstreamInfo.upstreamErrorMessage
                        ? { upstreamErrorMessage: upstreamInfo.upstreamErrorMessage }
                        : {}),
                    ...(retryAfter ? { retryAfter } : {}),
                    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
                    failureLayer: isAuthStatus
                        ? 'PROVIDER_AUTH'
                        : isTimeoutStatus
                            ? 'PROVIDER_TIMEOUT'
                            : isServerErr
                                ? 'PROVIDER_UPSTREAM_5XX'
                                : 'PROVIDER_BAD_REQUEST',
                    retryable: isTransientRetryable,
                });
            }
            const json = await resp.json();
            const providerDurationMs = Date.now() - providerStartedAt;
            const blockReason = sanitizeSafeDiagnosticField(json?.promptFeedback?.blockReason, 64);
            if (blockReason) {
                throw new AppError(`Vision OCR request was blocked by the Gemini provider (${blockReason}).`, 502, 'VISION_OCR_PROVIDER_ERROR', {
                    provider: config.provider,
                    providerHost,
                    modelId: sanitizeSafeDiagnosticField(json?.modelVersion || config.modelId, 120),
                    upstreamStatus: resp.status,
                    providerHttpStatus: resp.status,
                    providerDurationMs,
                    streamed: false,
                    responseFormatUsed: 'json_object',
                    outputLayoutUsed: outputLayout,
                    maxTokensUsed: resolvedMaxTokens,
                    upstreamErrorCode: blockReason,
                    failureLayer: 'PROVIDER_CONTENT_BLOCKED',
                    retryable: false,
                });
            }
            const firstCandidate = json?.candidates?.[0];
            const rawFinishReason = typeof firstCandidate?.finishReason === 'string' && firstCandidate.finishReason.trim()
                ? firstCandidate.finishReason.trim().toUpperCase()
                : null;
            if (rawFinishReason && GEMINI_BLOCKED_FINISH_REASONS.has(rawFinishReason)) {
                throw new AppError(`Vision OCR response was blocked by the Gemini provider (${rawFinishReason}).`, 502, 'VISION_OCR_PROVIDER_ERROR', {
                    provider: config.provider,
                    providerHost,
                    modelId: sanitizeSafeDiagnosticField(json?.modelVersion || config.modelId, 120),
                    upstreamStatus: resp.status,
                    providerHttpStatus: resp.status,
                    providerDurationMs,
                    streamed: false,
                    responseFormatUsed: 'json_object',
                    outputLayoutUsed: outputLayout,
                    maxTokensUsed: resolvedMaxTokens,
                    finishReason: rawFinishReason,
                    upstreamErrorCode: rawFinishReason,
                    failureLayer: 'PROVIDER_CONTENT_BLOCKED',
                    retryable: false,
                });
            }
            const normalizedFinishReason = rawFinishReason === 'MAX_TOKENS' ? 'length' : rawFinishReason;
            const partsArr = Array.isArray(firstCandidate?.content?.parts) ? firstCandidate.content.parts : [];
            const extractedText = partsArr
                .filter((part) => !part?.thought && typeof part?.text === 'string')
                .map((part) => part.text)
                .join('');
            if (!extractedText.trim()) {
                if (normalizedFinishReason === 'length') {
                    throw new AppError(`Vision OCR response was truncated at maxOutputTokens=${resolvedMaxTokens} before producing JSON content (finishReason=MAX_TOKENS). Crop the image into smaller FAT/SNF sections, retry, or enter rows manually.`, 502, 'VISION_OCR_TRUNCATED_RESPONSE', {
                        provider: config.provider,
                        providerHost,
                        modelId: sanitizeSafeDiagnosticField(json?.modelVersion || config.modelId, 120),
                        finishReason: normalizedFinishReason,
                        contentLength: 0,
                        truncated: true,
                        streamed: false,
                        responseFormatUsed: 'json_object',
                        outputLayoutUsed: outputLayout,
                        maxTokensUsed: resolvedMaxTokens,
                        providerDurationMs,
                        providerHttpStatus: resp.status,
                        failureLayer: 'RESPONSE_TRUNCATED',
                        retryable: true,
                    });
                }
                throw new AppError('Vision OCR provider returned an empty response payload.', 502, 'VISION_OCR_EMPTY_RESPONSE', {
                    provider: config.provider,
                    providerHost,
                    modelId: sanitizeSafeDiagnosticField(json?.modelVersion || config.modelId, 120),
                    finishReason: normalizedFinishReason,
                    contentLength: 0,
                    streamed: false,
                    responseFormatUsed: 'json_object',
                    outputLayoutUsed: outputLayout,
                    maxTokensUsed: resolvedMaxTokens,
                    providerDurationMs,
                    providerHttpStatus: resp.status,
                    failureLayer: 'RESPONSE_EMPTY',
                    retryable: true,
                });
            }
            return {
                rawContent: extractedText,
                modelId: json?.modelVersion || config.modelId,
                finishReason: normalizedFinishReason,
                provider: config.provider,
                streamed: false,
                responseFormatUsed: 'json_object',
                outputLayoutUsed: outputLayout,
                maxTokensUsed: resolvedMaxTokens,
                providerDurationMs,
                providerHttpStatus: resp.status,
            };
        }
        catch (err) {
            if (err instanceof AppError)
                throw err;
            const providerDurationMs = Date.now() - providerStartedAt;
            if (cancelledByExternalSignal && !timedOutByTimer) {
                throw new AppError('Vision OCR extraction was cancelled.', 499, 'VISION_OCR_CANCELLED', {
                    provider: config.provider,
                    providerHost,
                    modelId: sanitizeSafeDiagnosticField(config.modelId, 120),
                    providerDurationMs,
                    failureLayer: 'CLIENT_CANCELLED',
                    retryable: true,
                });
            }
            if (err?.name === 'AbortError' || timedOutByTimer) {
                throw new AppError(`Vision OCR extraction timed out after ${config.timeoutMs}ms`, 504, 'VISION_OCR_TIMEOUT', {
                    provider: config.provider,
                    providerHost,
                    modelId: sanitizeSafeDiagnosticField(config.modelId, 120),
                    providerDurationMs,
                    streamed: false,
                    responseFormatUsed: 'json_object',
                    timeoutLayer: 'PROVIDER_HTTP_TIMEOUT',
                    failureLayer: 'PROVIDER_TIMEOUT',
                    retryable: true,
                });
            }
            const causeCode = String(err?.cause?.code || err?.code || '').toUpperCase();
            const rawMsg = String(err?.message || 'network error');
            const isDns = causeCode === 'ENOTFOUND' || causeCode === 'EAI_AGAIN' || /getaddrinfo|enotfound/i.test(rawMsg);
            const isSocketTimeout = causeCode === 'ETIMEDOUT' ||
                causeCode === 'UND_ERR_CONNECT_TIMEOUT' ||
                causeCode === 'UND_ERR_HEADERS_TIMEOUT' ||
                causeCode === 'UND_ERR_BODY_TIMEOUT' ||
                /timed\s*out/i.test(rawMsg);
            const isConnReset = causeCode === 'ECONNRESET' ||
                causeCode === 'ECONNREFUSED' ||
                causeCode === 'EPIPE' ||
                causeCode === 'UND_ERR_SOCKET' ||
                /econnreset|socket hang up|econnrefused/i.test(rawMsg);
            if (isSocketTimeout) {
                throw new AppError(`Vision OCR provider socket timed out after ${providerDurationMs}ms`, 504, 'VISION_OCR_TIMEOUT', {
                    provider: config.provider,
                    providerHost,
                    modelId: sanitizeSafeDiagnosticField(config.modelId, 120),
                    providerDurationMs,
                    streamed: false,
                    responseFormatUsed: 'json_object',
                    timeoutLayer: 'PROVIDER_SOCKET_TIMEOUT',
                    failureLayer: 'PROVIDER_SOCKET_TIMEOUT',
                    causeCode: causeCode || undefined,
                    retryable: true,
                });
            }
            const safeErrMessage = sanitizeUpstreamErrorText(rawMsg);
            throw new AppError(`Vision OCR request failed: ${safeErrMessage || 'network error'}`, 502, 'VISION_OCR_REQUEST_FAILED', {
                provider: config.provider,
                providerHost,
                modelId: sanitizeSafeDiagnosticField(config.modelId, 120),
                providerDurationMs,
                streamed: false,
                responseFormatUsed: 'json_object',
                failureLayer: isDns ? 'PROVIDER_DNS' : isConnReset ? 'PROVIDER_CONNECTION_RESET' : 'PROVIDER_NETWORK',
                causeCode: causeCode || undefined,
                retryable: true,
            });
        }
        finally {
            clearTimeout(timer);
            if (params.signal) {
                params.signal.removeEventListener('abort', onExternalAbort);
            }
        }
    }
}
export class VisionOcrService {
    customClient;
    customFetch;
    pdfRenderer;
    constructor(options) {
        this.customClient = options?.client;
        this.customFetch = options?.fetchImpl;
        this.pdfRenderer = options?.pdfRenderer || defaultPdfPageRenderer;
    }
    validateDocumentInput(input, config) {
        const mimeType = String(input.mimeType || '').trim().toLowerCase();
        if (!SUPPORTED_MIME_TYPES.has(mimeType)) {
            throw new AppError(`Unsupported rate chart document MIME type '${input.mimeType}'. Supported formats: JPG, PNG, WebP, PDF.`, 400, 'UNSUPPORTED_DOCUMENT_TYPE');
        }
        const stripped = String(input.fileBase64 || '')
            .replace(/^data:[^;]+;base64,/, '')
            .trim();
        if (!stripped) {
            throw new AppError('Document payload is empty.', 400, 'EMPTY_DOCUMENT');
        }
        const compact = stripped.replace(/\s+/g, '');
        if (!compact) {
            throw new AppError('Document payload is empty.', 400, 'EMPTY_DOCUMENT');
        }
        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact) || compact.length % 4 === 1) {
            throw new AppError('Invalid base64 document payload.', 400, 'INVALID_BASE64_DOCUMENT');
        }
        let buf;
        try {
            buf = Buffer.from(compact, 'base64');
        }
        catch {
            throw new AppError('Invalid base64 document payload.', 400, 'INVALID_BASE64_DOCUMENT');
        }
        if (buf.byteLength === 0) {
            throw new AppError('Uploaded document contains zero bytes.', 400, 'EMPTY_DOCUMENT');
        }
        if (buf.byteLength > config.maxFileBytes) {
            throw new AppError(`Document size (${Math.ceil(buf.byteLength / 1024)} KB) exceeds limit of ${Math.floor(config.maxFileBytes / 1024)} KB.`, 413, 'DOCUMENT_TOO_LARGE');
        }
        const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;
        const isPdf = normalizedMime === 'application/pdf';
        if (isPdf && buf.subarray(0, 4).toString('utf8') !== '%PDF') {
            throw new AppError('Uploaded PDF header is invalid.', 400, 'INVALID_PDF_HEADER');
        }
        const cleanBase64 = buf.toString('base64');
        return {
            cleanBase64,
            buffer: buf,
            mimeType: normalizedMime,
            isPdf,
            documentDataUrl: `data:${normalizedMime};base64,${cleanBase64}`,
        };
    }
    async extractRateMatrix(input, configOverrides) {
        const config = resolveVisionOcrConfig(configOverrides);
        const { buffer, mimeType, isPdf, documentDataUrl } = this.validateDocumentInput(input, config);
        validateVisionOcrConfig(config);
        const axesMode = input.targetAxesMode || 'FAT_SNF';
        const milkCategory = input.milkCategoryHint || 'COW';
        const safeFileName = input.fileName || (isPdf ? 'rate-chart.pdf' : 'rate-chart.png');
        let imageDataUrls;
        let pageCountNote = '';
        if (isPdf && shouldRenderPdfToImages(config)) {
            input.onProgress?.({ stage: 'RENDERING_PDF', progressPercent: 18, detail: 'Rendering PDF pages to images' });
            const renderedPages = await this.pdfRenderer.renderPdfBufferToImages(buffer);
            if (renderedPages.length === 0) {
                throw new AppError('PDF rendered zero pages and cannot be processed for Vision OCR.', 400, 'INVALID_PDF_DOCUMENT');
            }
            imageDataUrls = renderedPages.map((p) => p.dataUrl);
            pageCountNote = [
                `This PDF ("${safeFileName}") was converted server-side into ${renderedPages.length} ordered page image(s): Page 1 through Page ${renderedPages.length}, attached in exact sequential order.`,
                `Page-order rules: Extract rows sequentially from Page 1 to Page ${renderedPages.length}. Never merge, interleave, or mix table rows or column headers across different pages. Do not skip any page.`,
            ].join('\n');
        }
        // Use compact 2D matrix output on Attempt 1 for FAT_SNF charts (~10x fewer output tokens,
        // eliminating finish_reason=length truncation on dense printed milk rate cards).
        // When targetAxesMode is FAT_SNF_DEGREE (e.g. COW = FAT_SNF_DEGREE, BUFFALO = FAT_SNF globally),
        // allow compact_matrix alongside rows so 2D FAT_SNF / FAT_ONLY source charts never get forced into 400+ verbose rows objects.
        const primaryOutputLayout = axesMode === 'FAT_SNF' ? 'compact_matrix' : 'rows';
        const retryOutputLayout = 'compact_matrix';
        const buildPromptForLayout = (layout) => {
            const isCompactFatSnf = layout === 'compact_matrix' && (axesMode === 'FAT_SNF' || axesMode === 'FAT_SNF_DEGREE');
            const isCompactFatOnly = layout === 'compact_matrix' && axesMode === 'FAT_ONLY';
            const canonicalExample = isCompactFatSnf
                ? JSON.stringify({
                    milkCategory,
                    axesMode: 'FAT_SNF',
                    documentTitle: null,
                    effectiveDate: null,
                    warnings: [],
                    snfValues: [8.5, 8.6, 8.7],
                    fatRows: [
                        [6.0, 49.3, 50.3, 51.3],
                        [6.1, 49.6, 50.6, 51.6],
                    ],
                    cellNotes: [],
                    rows: null,
                })
                : isCompactFatOnly
                    ? JSON.stringify({
                        milkCategory,
                        axesMode: 'FAT_ONLY',
                        warnings: [],
                        snfValues: [],
                        fatRows: [
                            [3.5, 41.5],
                            [3.6, 42.0],
                        ],
                        cellNotes: [],
                    })
                    : axesMode === 'FAT_SNF_DEGREE'
                        ? JSON.stringify({
                            milkCategory,
                            axesMode: 'FAT_SNF',
                            documentTitle: null,
                            effectiveDate: null,
                            warnings: [],
                            snfValues: [8.5, 8.6],
                            fatRows: [[6.0, 49.3, 50.3]],
                            cellNotes: [],
                            rows: null,
                        })
                        : JSON.stringify({
                            milkCategory,
                            axesMode,
                            warnings: [],
                            rows: [
                                {
                                    fat: 3.5,
                                    snf: null,
                                    degree: null,
                                    ratePerLiter: 41.5,
                                    confidence: 0.95,
                                    rawText: null,
                                },
                            ],
                        });
            const mappingRule = isCompactFatSnf
                ? 'Output a compact 2D matrix: snfValues is the ordered array of horizontal SNF column headers; each element of fatRows is [fatValue, rateForCol0, rateForCol1, ...] matching snfValues length + 1 verbatim (set rows=null). Use null for missing/unreadable rates.'
                : isCompactFatOnly
                    ? 'Output a compact matrix: snfValues must be []; each element of fatRows is [fatValue, ratePerLiter]. Use null for missing/unreadable rates.'
                    : axesMode === 'FAT_ONLY'
                        ? 'Map each row to (fat, ratePerLiter) with snf=null and degree=null.'
                        : axesMode === 'FAT_SNF_DEGREE'
                            ? 'If the printed table explicitly has a Degree/CLR column or 3 axes, set axesMode="FAT_SNF_DEGREE", snfValues=null, fatRows=null, cellNotes=null, and put each cell in rows=(fat, snf, degree, ratePerLiter, confidence, rawText). CRITICAL TOKEN SAVER: If the printed table only shows 2 axes (Fat/Snf, NO CLR/Degree column — e.g. BUFFALO = FAT_SNF), set axesMode="FAT_SNF", add "DEGREE_COLUMN_NOT_PRINTED" to warnings, set rows=null, and output ONLY the compact matrix snfValues=[...] + fatRows=[[fat, rate0, rate1, ...], ...] + cellNotes=[] (~10x fewer tokens!).'
                            : 'Map each cell to (fat, snf, ratePerLiter) with degree=null.';
            const formatRules = isCompactFatSnf
                ? [
                    '- Include the exact root fields: milkCategory, axesMode, documentTitle, effectiveDate, warnings, snfValues, fatRows, cellNotes.',
                    '- Copy EVERY printed horizontal SNF column header verbatim in ascending order into snfValues (e.g. [8.5,8.6,8.7,...,9.5]). Never omit snfValues and never set axesMode="FAT_ONLY" when multiple rate columns appear per Fat row.',
                    '- Every fatRows entry must start with the printed FAT coordinate followed by exactly one rate per entry in snfValues (same order, no skipped columns, no invented numbers, exact two-decimal printed precision such as 53.55 or 69.75 — never round 53.55 to 53.6 or 69.75 to 69.7).',
                    '- Keep cellNotes empty [] for clearly legible cells; add {fat, snf, confidence, rawText} only for ambiguous, smudged, or unreadable cells (confidence 0..1).',
                ]
                : isCompactFatOnly
                    ? [
                        '- Include the exact root fields: milkCategory, axesMode, warnings, snfValues, fatRows, cellNotes.',
                        '- Each fatRows entry must be [fat, ratePerLiter] (exactly 2 elements). Keep cellNotes empty [] unless a cell is ambiguous/unreadable.',
                    ]
                    : axesMode === 'FAT_SNF_DEGREE'
                        ? [
                            '- Include root fields: milkCategory, axesMode, documentTitle, effectiveDate, warnings, snfValues, fatRows, cellNotes, rows.',
                            '- Prefer compact snfValues + fatRows + cellNotes (with rows=null) whenever NO Degree/CLR column is printed on the chart.',
                            '- Only populate rows (and set snfValues=null, fatRows=null, cellNotes=null) when printed CLR/Degree values exist on the chart.',
                        ]
                        : [
                            '- Include the exact root fields: milkCategory, axesMode, warnings, rows.',
                            '- Every item in rows must contain the exact fields: fat, snf, degree, ratePerLiter, confidence, rawText. Never omit snf for a two-dimensional FAT×SNF matrix.',
                            '- Preserve exact two-decimal rate precision (e.g. 53.55, 69.75).',
                            '- For clearly readable numeric cells, set rawText to null to keep output compact; populate rawText only for ambiguous, smudged, or unreadable cells.',
                        ];
            return [
                `Extract the dairy milk procurement rate table from this ${isPdf ? (imageDataUrls ? 'multi-page PDF (rendered as ordered page images)' : 'PDF') : 'image'} (${mimeType}).`,
                pageCountNote,
                input.targetAxesMode
                    ? `Target Dairy Hint (DO NOT OVERWRITE SOURCE): milkCategoryHint=${input.milkCategoryHint || 'unspecified'}, targetAxesMode=${input.targetAxesMode}.`
                    : `Target Dairy Hint: none — detect source milk category${input.milkCategoryHint ? ` (optional hint: ${input.milkCategoryHint})` : ''} and source axesMode solely from the printed document.`,
                'Document category & axes detection (CRITICAL — DO NOT FORCE TARGET HINT):',
                '- Read the printed header/title verbatim (including Marathi/Hindi/English titles such as "म्हैस दूध दरपत्रक" = BUFFALO and "गाय दूध दरपत्रक" = COW). Set milkCategory to the DOCUMENT\'s actual milk category (never overwrite BUFFALO with COW hint).',
                '- If the document has a printed title or effective date, include them in optional documentTitle and effectiveDate fields (YYYY-MM-DD when clearly readable).',
                '- Detect the DOCUMENT\'s actual axesMode from printed headers: FAT_SNF if only FAT and SNF are printed (do NOT invent Degree/CLR values), FAT_ONLY if only FAT is printed, FAT_SNF_DEGREE only if CLR/Degree is explicitly printed.',
                mappingRule,
                'Table axis orientation rules (CRITICAL — DO NOT TRANSPOSE):',
                '- Inspect printed row labels and column headers literally (including English and regional headers such as "FAT"/"फॅट" vs "SNF"/"एस.एन.एफ." vs "CLR"/"Degree").',
                '- When vertical row headers contain FAT values (for example 6.0 to 10.0) and horizontal column headers across the top contain SNF values (for example 8.5 to 9.5), map EVERY intersection as fat=rowHeader and snf=columnHeader. Never transpose FAT and SNF.',
                '- If printed headers instead place FAT along columns and SNF along rows, follow the printed axis headers literally so each row gets the printed FAT coordinate in fat and the printed SNF coordinate in snf.',
                '- Never swap or guess unclear headers; if axis orientation is unlabeled or ambiguous, add "AXIS_ORIENTATION_AMBIGUOUS" to warnings and lower cell confidence (< 0.7).',
                'Output format rules:',
                '- Return exactly one JSON object (compact, minified, no indentation, no newlines).',
                '- Never return a top-level JSON array.',
                '- Never wrap the response in Markdown code fences.',
                ...formatRules,
                '- Never invent or interpolate missing values; use null for unreadable or missing values.',
                `Canonical JSON example: ${canonicalExample}`,
            ]
                .filter(Boolean)
                .join('\n');
        };
        const client = this.customClient ||
            (config.provider === 'GOOGLE_GEMINI'
                ? new GoogleGeminiVisionClient(this.customFetch || fetch)
                : new OpenAICompatibleVisionClient(config.provider, this.customFetch || fetch));
        const primaryModelId = config.modelId;
        const fallbackModels = (config.fallbackModels || []).filter((m) => m && m.trim() && m.trim().toLowerCase() !== primaryModelId.trim().toLowerCase());
        let currentConfig = { ...config };
        let currentClient = client;
        let fallbackModelIdx = 0;
        let fallbackModelUsed = false;
        let protocolFallbackUsed = false;
        let activeAttemptIsFallbackModel = false;
        const attemptedModels = [primaryModelId];
        const recordAttemptedModel = (modelName) => {
            const safe = sanitizeSafeDiagnosticField(modelName, 120) || modelName;
            if (!attemptedModels.some((m) => m.toLowerCase() === safe.toLowerCase())) {
                attemptedModels.push(safe);
            }
        };
        const getActiveProviderHost = () => getSafeProviderHost(currentConfig.apiBaseUrl);
        const maxRetries = Math.min(MAX_VISION_OCR_MAX_RETRIES, Math.max(0, Math.floor(config.maxRetries ?? DEFAULT_VISION_OCR_MAX_RETRIES)));
        const maxAttempts = maxRetries + 1;
        const retryBaseDelayMs = config.retryBaseDelayMs ?? DEFAULT_VISION_OCR_RETRY_BASE_DELAY_MS;
        const isTransientProviderRetryError = (err) => {
            if (!(err instanceof AppError))
                return false;
            const details = err.details || {};
            if (details.retryable === false || details.authError === true)
                return false;
            if (err.code === 'VISION_OCR_PROVIDER_ERROR') {
                const status = Number(details.upstreamStatus ?? details.providerHttpStatus ?? 0);
                return status === 408 || status === 500 || status === 502 || status === 503 || status === 504 || status >= 500;
            }
            if (err.code === 'VISION_OCR_REQUEST_FAILED') {
                const layer = String(details.failureLayer || '');
                return layer === 'PROVIDER_CONNECTION_RESET' || layer === 'PROVIDER_NETWORK';
            }
            return false;
        };
        const isFallbackModelAdvanceError = (err) => {
            if (!activeAttemptIsFallbackModel)
                return false;
            if (!isGoogleGeminiBaseUrl(currentConfig.apiBaseUrl))
                return false;
            if (fallbackModelIdx >= fallbackModels.length)
                return false;
            if (!(err instanceof AppError))
                return false;
            const details = err.details || {};
            const status = Number(details.providerHttpStatus ?? details.upstreamStatus ?? 0);
            return ((err.code === 'VISION_OCR_PROVIDER_ERROR' && status === 404) ||
                err.code === 'VISION_OCR_QUOTA_EXCEEDED');
        };
        const isRecoverableJsonRetryError = (err) => {
            if (!(err instanceof AppError))
                return false;
            const details = err.details || {};
            return (err.code === 'VISION_OCR_INVALID_JSON' ||
                err.code === 'VISION_OCR_TRUNCATED_RESPONSE' ||
                err.code === 'VISION_OCR_EMPTY_RESPONSE' ||
                (err.code === 'VISION_OCR_PROVIDER_ERROR' &&
                    currentConfig.provider !== 'GOOGLE_GEMINI' &&
                    details.upstreamStatus === 400));
        };
        const computeTransientRetryDelayMs = (err, transientRetryNumber) => {
            const details = err.details || {};
            const headerMs = typeof details.retryAfter === 'string' ? parseRetryAfterMs(details.retryAfter) : undefined;
            if (headerMs !== undefined) {
                return headerMs;
            }
            const expBase = retryBaseDelayMs * 2 ** Math.max(0, transientRetryNumber - 1);
            const jitterCap = retryBaseDelayMs >= 200 ? Math.min(250, Math.floor(retryBaseDelayMs * 0.25)) : 0;
            const jitter = jitterCap > 0 ? Math.floor(Math.random() * jitterCap) : 0;
            return Math.min(MAX_VISION_OCR_RETRY_DELAY_MS, expBase + jitter);
        };
        const baseMaxTokens = config.maxTokens ?? DEFAULT_VISION_OCR_MAX_TOKENS;
        const canEscalateMaxTokens = !isOpenAiBaseUrl(config.apiBaseUrl);
        const retryMaxTokens = canEscalateMaxTokens
            ? Math.min(MAX_VISION_OCR_MAX_TOKENS, Math.max(baseMaxTokens * 2, 32768))
            : baseMaxTokens;
        const startedAt = Date.now();
        const attempt1TimeoutMs = config.timeoutMs >= 60000
            ? Math.min(config.timeoutMs, Math.floor(config.timeoutMs * 0.78))
            : config.timeoutMs;
        let totalProviderDurationMs = 0;
        const runAttempt = async (options) => {
            input.onProgress?.({
                stage: options.isFallbackMode ? 'RETRYING_FALLBACK' : 'PROVIDER_REQUEST',
                progressPercent: options.attemptNumber === 1 ? 35 : Math.min(80, 35 + (options.attemptNumber - 1) * 20),
                attempt: options.attemptNumber,
                maxAttempts,
                retryCount: options.retryCount,
                provider: currentConfig.provider,
                modelId: currentConfig.modelId,
                primaryModelId,
                fallbackModelUsed,
                protocolFallbackUsed,
                attemptedModels: [...attemptedModels],
            });
            const attemptConfig = options.timeoutMsOverride !== undefined
                ? { ...currentConfig, timeoutMs: options.timeoutMsOverride }
                : currentConfig;
            const attemptStart = Date.now();
            let providerResp;
            try {
                providerResp = await currentClient.extractStructuredTable({
                    documentDataUrl,
                    imageDataUrls,
                    isPdf,
                    fileName: safeFileName,
                    prompt: options.promptText,
                    config: attemptConfig,
                    responseFormatMode: options.responseFormatMode,
                    streamMode: options.streamMode,
                    outputLayout: options.outputLayout,
                    allowCompactMatrixInRowsSchema: axesMode === 'FAT_SNF_DEGREE',
                    maxTokensOverride: options.maxTokensOverride,
                    omitReasoningOverrides: options.omitReasoningOverrides,
                    signal: input.signal,
                });
            }
            catch (err) {
                totalProviderDurationMs += Number(err?.details?.providerDurationMs ?? (Date.now() - attemptStart));
                throw err;
            }
            totalProviderDurationMs += Number(providerResp.providerDurationMs ?? (Date.now() - attemptStart));
            const resolvedModel = providerResp.modelId || currentConfig.modelId;
            const parsedResult = parseVisionOcrJsonContent(providerResp.rawContent, {
                provider: providerResp.provider || currentConfig.provider,
                modelId: resolvedModel,
                finishReason: providerResp.finishReason ?? null,
                retryUsed: options.retryCount > 0,
                streamed: providerResp.streamed,
                responseFormatUsed: providerResp.responseFormatUsed,
                outputLayoutUsed: providerResp.outputLayoutUsed ?? options.outputLayout,
                maxTokensUsed: providerResp.maxTokensUsed ?? options.maxTokensOverride,
            });
            return {
                resolvedModelId: resolvedModel,
                providerResp,
                parsedResult,
            };
        };
        const decorateFailure = (err, extra) => {
            if (!(err instanceof AppError))
                return err;
            const prevDetails = err.details || {};
            return new AppError(err.message, err.statusCode, err.code, {
                ...prevDetails,
                provider: prevDetails['provider'] ?? currentConfig.provider,
                providerHost: prevDetails['providerHost'] ?? getActiveProviderHost(),
                modelId: prevDetails['modelId'] ?? sanitizeSafeDiagnosticField(currentConfig.modelId, 120),
                primaryModelId: sanitizeSafeDiagnosticField(primaryModelId, 120),
                fallbackModelUsed,
                protocolFallbackUsed,
                attemptedModels: [...attemptedModels],
                providerDurationMs: totalProviderDurationMs,
                totalDurationMs: Date.now() - startedAt,
                retryCount: extra.retryCount,
                attemptNumber: extra.attemptNumber,
                maxAttempts,
                retryUsed: extra.retryUsed,
                ...(extra.firstAttemptErrorCode ? { firstAttemptErrorCode: extra.firstAttemptErrorCode } : {}),
            });
        };
        let attemptOutcome;
        let expandedOutcome;
        let attemptNumber = 1;
        let retryCount = 0;
        let transientRetryCount = 0;
        let jsonFallbackUsed = false;
        let snfHeaderRecoveryUsed = false;
        let recoveredFromCode = null;
        let currentPrompt = buildPromptForLayout(primaryOutputLayout);
        let currentResponseFormat = config.provider === 'GOOGLE_GEMINI' ? 'json_object' : 'json_schema';
        let currentStreamMode = config.provider === 'GOOGLE_GEMINI' ? false : true;
        let currentOutputLayout = primaryOutputLayout;
        let currentMaxTokens = baseMaxTokens;
        let currentOmitReasoningOverrides = false;
        while (!attemptOutcome) {
            const elapsedMs = Date.now() - startedAt;
            const remainingMs = config.timeoutMs - elapsedMs;
            const attemptTimeoutMs = attemptNumber === 1
                ? attempt1TimeoutMs
                : config.timeoutMs >= 5000
                    ? Math.max(1000, remainingMs)
                    : config.timeoutMs;
            try {
                const candidateOutcome = await runAttempt({
                    attemptNumber,
                    retryCount,
                    promptText: currentPrompt,
                    responseFormatMode: currentResponseFormat,
                    streamMode: currentStreamMode,
                    outputLayout: currentOutputLayout,
                    maxTokensOverride: currentMaxTokens,
                    timeoutMsOverride: attemptTimeoutMs,
                    omitReasoningOverrides: currentOmitReasoningOverrides,
                    isFallbackMode: (jsonFallbackUsed || snfHeaderRecoveryUsed || activeAttemptIsFallbackModel || protocolFallbackUsed) &&
                        attemptNumber > 1 &&
                        transientRetryCount === 0,
                });
                // Inspect 2D matrix coordinate integrity before committing: recover once via compact_matrix
                // if the model flattened a 2D FAT×SNF table without SNF column headers.
                const { candidate: preCandidate } = normalizeVisionOcrPayload(candidateOutcome.parsedResult.parsedRaw, candidateOutcome.resolvedModelId);
                const preExpanded = expandVisionOcrCandidate(preCandidate, axesMode);
                const canRetryForSnf = !snfHeaderRecoveryUsed &&
                    !this.customClient &&
                    retryCount < maxRetries &&
                    (config.timeoutMs < 5000 || config.timeoutMs - (Date.now() - startedAt) >= 5000);
                const missingSnfDefect = (preExpanded.success && preExpanded.matrixDefect === 'MISSING_SNF_HEADERS_IN_2D_MATRIX') ||
                    (!preExpanded.success && preExpanded.issues.some((i) => i.path === 'snfValues'));
                if (missingSnfDefect && canRetryForSnf) {
                    snfHeaderRecoveryUsed = true;
                    recoveredFromCode = 'MATRIX_SNF_HEADERS_MISSING';
                    retryCount += 1;
                    attemptNumber += 1;
                    currentOutputLayout = 'compact_matrix';
                    currentResponseFormat = currentConfig.provider === 'GOOGLE_GEMINI' ? 'json_object' : 'json_schema';
                    currentStreamMode = false;
                    currentPrompt = [
                        buildPromptForLayout('compact_matrix'),
                        'RECOVERY NOTICE: Previous attempt omitted the SNF column headers for a 2D matrix (multiple rate entries per Fat row had null/missing SNF). Read the horizontal SNF header row (e.g. 8.5, 8.6, 8.7, ..., 9.5) into snfValues and encode each Fat row as [fat, rateForCol0, rateForCol1, ...] with exact two-decimal printed precision (never round 53.55 to 53.6 or 69.75 to 69.7). Do NOT return axesMode="FAT_ONLY" for a multi-column table.',
                    ].join('\n');
                    continue;
                }
                attemptOutcome = candidateOutcome;
                expandedOutcome = preExpanded;
            }
            catch (attemptErr) {
                if (attemptErr instanceof AppError && attemptErr.code === 'VISION_OCR_CANCELLED') {
                    throw decorateFailure(attemptErr, {
                        retryCount,
                        attemptNumber,
                        retryUsed: retryCount > 0,
                        firstAttemptErrorCode: recoveredFromCode,
                    });
                }
                const isTransient = isTransientProviderRetryError(attemptErr);
                const shouldAdvanceFallback = !isTransient && isFallbackModelAdvanceError(attemptErr);
                const isRecoverableJson = !isTransient && !shouldAdvanceFallback && !jsonFallbackUsed && isRecoverableJsonRetryError(attemptErr);
                if ((isTransient || shouldAdvanceFallback) && retryCount < maxRetries) {
                    const errApp = attemptErr;
                    const errDetails = errApp.details || {};
                    const nextTransientRetry = transientRetryCount + 1;
                    const rawDelayMs = computeTransientRetryDelayMs(errApp, nextTransientRetry);
                    const remainingAfterErr = config.timeoutMs - (Date.now() - startedAt);
                    const fromSseStream = Boolean(errDetails.fromSseStream);
                    // On same-host Google Gemini OpenAI-compat non-SSE 5xx/408 errors, switch to the native
                    // generateContent endpoint (same host & API key) instead of repeating the compat shim.
                    const shouldSwitchToNativeGemini = !this.customClient &&
                        !protocolFallbackUsed &&
                        !fromSseStream &&
                        isGoogleGeminiOpenAiCompatBaseUrl(currentConfig.apiBaseUrl);
                    // On persistent upstream unavailability (after primary already failed twice, or when
                    // advancing past a failing fallback model), rotate to the next same-host fallback model.
                    const shouldSwitchFallbackModel = !this.customClient &&
                        fallbackModelIdx < fallbackModels.length &&
                        (shouldAdvanceFallback || (maxRetries >= 2 && (activeAttemptIsFallbackModel || attemptNumber >= 2)));
                    const nextModelId = shouldSwitchFallbackModel ? fallbackModels[fallbackModelIdx] : currentConfig.modelId;
                    const delayMs = shouldSwitchFallbackModel || shouldSwitchToNativeGemini ? Math.min(rawDelayMs, 2000) : rawDelayMs;
                    const hasBudgetForRetry = config.timeoutMs < 5000
                        ? delayMs < remainingAfterErr
                        : remainingAfterErr - delayMs >= MIN_RETRY_EXECUTION_MARGIN_MS;
                    if (hasBudgetForRetry) {
                        if (!recoveredFromCode) {
                            recoveredFromCode = errApp.code;
                        }
                        if (shouldSwitchToNativeGemini && isPdf && (!imageDataUrls || imageDataUrls.length === 0)) {
                            const renderedPages = await this.pdfRenderer.renderPdfBufferToImages(buffer);
                            if (renderedPages.length > 0) {
                                imageDataUrls = renderedPages.map((p) => p.dataUrl);
                                pageCountNote = [
                                    `This PDF ("${safeFileName}") was converted server-side into ${renderedPages.length} ordered page image(s): Page 1 through Page ${renderedPages.length}, attached in exact sequential order.`,
                                    `Page-order rules: Extract rows sequentially from Page 1 to Page ${renderedPages.length}. Never merge, interleave, or mix table rows or column headers across different pages. Do not skip any page.`,
                                ].join('\n');
                                currentPrompt = buildPromptForLayout(currentOutputLayout);
                            }
                        }
                        if (shouldSwitchToNativeGemini) {
                            protocolFallbackUsed = true;
                            currentConfig = {
                                ...currentConfig,
                                provider: 'GOOGLE_GEMINI',
                                apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
                            };
                            currentClient = new GoogleGeminiVisionClient(this.customFetch || fetch);
                            currentResponseFormat = 'json_object';
                            currentStreamMode = false;
                        }
                        if (shouldSwitchFallbackModel) {
                            fallbackModelIdx += 1;
                            fallbackModelUsed = true;
                            activeAttemptIsFallbackModel = true;
                            currentConfig = {
                                ...currentConfig,
                                modelId: nextModelId,
                            };
                            recordAttemptedModel(nextModelId);
                        }
                        const nextRetryCount = retryCount + 1;
                        const nextAttemptNumber = attemptNumber + 1;
                        const lastHttpStatus = errDetails.providerHttpStatus != null
                            ? Number(errDetails.providerHttpStatus)
                            : errDetails.upstreamStatus != null
                                ? Number(errDetails.upstreamStatus)
                                : null;
                        const failureLayer = errDetails.failureLayer ? String(errDetails.failureLayer) : 'PROVIDER_UPSTREAM_5XX';
                        const isFallbackTransition = shouldSwitchFallbackModel || shouldSwitchToNativeGemini;
                        input.onProgress?.({
                            stage: isFallbackTransition ? 'RETRYING_FALLBACK' : 'RETRYING',
                            progressPercent: Math.min(72, 30 + nextRetryCount * 18),
                            attempt: nextAttemptNumber,
                            maxAttempts,
                            retryCount,
                            lastHttpStatus,
                            nextRetryDelayMs: delayMs,
                            failureLayer,
                            provider: currentConfig.provider,
                            modelId: currentConfig.modelId,
                            primaryModelId,
                            fallbackModelUsed,
                            protocolFallbackUsed,
                            attemptedModels: [...attemptedModels],
                            detail: shouldSwitchFallbackModel
                                ? `Switching to fallback model ${currentConfig.modelId} (${nextAttemptNumber}/${maxAttempts}) after ${lastHttpStatus ? `HTTP ${lastHttpStatus}` : failureLayer}`
                                : shouldSwitchToNativeGemini
                                    ? `Switching to native GOOGLE_GEMINI endpoint (${nextAttemptNumber}/${maxAttempts}) after ${lastHttpStatus ? `HTTP ${lastHttpStatus}` : failureLayer}`
                                    : `Retrying provider request (${nextAttemptNumber}/${maxAttempts}) after ${lastHttpStatus ? `HTTP ${lastHttpStatus}` : failureLayer}`,
                        });
                        try {
                            await sleepWithAbort(delayMs, input.signal);
                        }
                        catch (cancelErr) {
                            throw decorateFailure(cancelErr, {
                                retryCount,
                                attemptNumber,
                                retryUsed: retryCount > 0,
                                firstAttemptErrorCode: recoveredFromCode,
                            });
                        }
                        transientRetryCount = nextTransientRetry;
                        retryCount = nextRetryCount;
                        attemptNumber = nextAttemptNumber;
                        continue;
                    }
                }
                if (isRecoverableJson && retryCount < maxRetries) {
                    const remainingAfterErr = config.timeoutMs - (Date.now() - startedAt);
                    if (config.timeoutMs < 5000 || remainingAfterErr >= 5000) {
                        const errCode = attemptErr instanceof AppError ? attemptErr.code : 'VISION_OCR_INVALID_JSON';
                        if (!recoveredFromCode) {
                            recoveredFromCode = errCode;
                        }
                        jsonFallbackUsed = true;
                        retryCount += 1;
                        attemptNumber += 1;
                        currentMaxTokens = errCode === 'VISION_OCR_TRUNCATED_RESPONSE' ? retryMaxTokens : baseMaxTokens;
                        currentResponseFormat = 'json_object';
                        currentStreamMode = false;
                        currentOutputLayout = retryOutputLayout;
                        currentOmitReasoningOverrides = errCode === 'VISION_OCR_PROVIDER_ERROR';
                        currentPrompt = [
                            buildPromptForLayout(retryOutputLayout),
                            `RECOVERY NOTICE: Previous attempt returned ${errCode}. Output strictly ONE complete, valid, single-line MINIFIED JSON object with NO whitespace, NO newlines, NO Markdown fences, NO commentary, and NO repeated keys per cell. Use compact arrays (snfValues + fatRows with rows=null) whenever NO Degree/CLR column is printed on the chart so the entire table fits cleanly.`,
                        ].join('\n');
                        continue;
                    }
                }
                throw decorateFailure(attemptErr, {
                    retryCount,
                    attemptNumber,
                    retryUsed: retryCount > 0,
                    firstAttemptErrorCode: recoveredFromCode,
                });
            }
        }
        const retryUsed = retryCount > 0;
        input.onProgress?.({
            stage: 'VALIDATING_MATRIX',
            progressPercent: 88,
            attempt: attemptNumber,
            maxAttempts,
            retryCount,
            provider: currentConfig.provider,
            modelId: currentConfig.modelId,
            primaryModelId,
            fallbackModelUsed,
            protocolFallbackUsed,
            attemptedModels: [...attemptedModels],
        });
        const { resolvedModelId, providerResp, parsedResult } = attemptOutcome;
        const { candidate, diagnostics } = normalizeVisionOcrPayload(parsedResult.parsedRaw, resolvedModelId);
        const expanded = expandedOutcome ?? expandVisionOcrCandidate(candidate, axesMode);
        if (!expanded.success) {
            const issueSummary = expanded.issues
                .map((i) => (i.path ? `${i.path}: ${i.message}` : i.message))
                .join('; ');
            throw new AppError(`Vision OCR payload violated structured schema: ${issueSummary}`, 502, 'VISION_OCR_SCHEMA_MISMATCH', {
                ...diagnostics,
                provider: providerResp.provider || config.provider,
                finishReason: providerResp.finishReason ?? null,
                contentLength: parsedResult.contentLength,
                parseStage: 'zod_schema_validation',
                normalizationUsed: parsedResult.normalizationUsed,
                retryUsed,
                issues: expanded.issues,
            });
        }
        const payload = expanded.data;
        const warnings = [...(payload.warnings || [])];
        const missingSnfHeadersIn2dMatrix = expanded.matrixDefect === 'MISSING_SNF_HEADERS_IN_2D_MATRIX';
        if (missingSnfHeadersIn2dMatrix) {
            warnings.push('SNF_COORDINATES_MISSING_IN_2D_MATRIX: Multiple rate values share the same Fat coordinate without SNF column headers. Refusing to treat this 2D chart as FAT_ONLY or invent SNF headers; re-crop with visible SNF headers or enter SNF coordinates manually.');
        }
        if (retryUsed && recoveredFromCode) {
            if (fallbackModelUsed) {
                warnings.push(`OCR_MODEL_FALLBACK: Primary model '${primaryModelId}' was unavailable (${recoveredFromCode}); extraction recovered using fallback model '${resolvedModelId}'. Verify extracted rows carefully before saving Draft.`);
            }
            else if (protocolFallbackUsed) {
                warnings.push(`OCR_PROTOCOL_FALLBACK: OpenAI-compatible Gemini endpoint was unavailable (${recoveredFromCode}); extraction recovered via native GOOGLE_GEMINI endpoint (${resolvedModelId}). Verify extracted rows carefully before saving Draft.`);
            }
            else {
                warnings.push(`OCR output recovered via automatic retry after ${recoveredFromCode}; verify extracted rows carefully before saving Draft.`);
            }
        }
        const modelFlaggedAmbiguousAxis = warnings.some((w) => /AXIS_ORIENTATION_AMBIGUOUS|transpos|ambiguous\s+ax/i.test(w));
        // Detect source document milk category (Marathi/Hindi/English title takes priority over target UI hint!)
        const sourceDocumentTitle = sanitizeSafeDiagnosticField(payload.documentTitle, 200) || null;
        const printedEffectiveDate = sanitizeSafeDiagnosticField(payload.effectiveDate, 40) || null;
        const warningJoined = warnings.join(' ');
        const titleDetectedCategory = detectMilkCategoryFromDocumentText(sourceDocumentTitle) ||
            detectMilkCategoryFromDocumentText(warningJoined);
        const detectedMilkCategory = titleDetectedCategory || (payload.milkCategory === 'COW' || payload.milkCategory === 'BUFFALO' ? payload.milkCategory : null);
        // Infer source document axes honestly from extracted cells so a 2D FAT_SNF chart is NEVER forced into FAT_SNF_DEGREE
        // and NEVER silently downgraded to FAT_ONLY when repeated Fat rows lack SNF headers.
        const hasAnyNonNullDegree = payload.rows.some((r) => typeof r.degree === 'number' && Number.isFinite(r.degree));
        const hasAnyNonNullSnf = payload.rows.some((r) => typeof r.snf === 'number' && Number.isFinite(r.snf));
        const detectedAxesMode = hasAnyNonNullDegree
            ? 'FAT_SNF_DEGREE'
            : hasAnyNonNullSnf || missingSnfHeadersIn2dMatrix
                ? 'FAT_SNF'
                : payload.axesMode === 'FAT_ONLY'
                    ? 'FAT_ONLY'
                    : axesMode;
        const categoryMismatch = Boolean(input.milkCategoryHint && detectedMilkCategory && detectedMilkCategory !== input.milkCategoryHint);
        const axesMismatch = Boolean(input.targetAxesMode && detectedAxesMode !== input.targetAxesMode);
        // When caller did not force a targetAxesMode, validate against the source document's detected axes.
        // When a 2D/1D source document lacks Degree/SNF, validate extracted cells against the source chart's actual axes rather than falsely marking every cell invalid.
        const validationAxesMode = missingSnfHeadersIn2dMatrix
            ? 'FAT_SNF'
            : !input.targetAxesMode
                ? detectedAxesMode
                : !hasAnyNonNullDegree && hasAnyNonNullSnf && axesMode === 'FAT_SNF_DEGREE'
                    ? 'FAT_SNF'
                    : !hasAnyNonNullDegree && !hasAnyNonNullSnf && payload.axesMode === 'FAT_ONLY'
                        ? 'FAT_ONLY'
                        : axesMode;
        const validationMilkCategory = detectedMilkCategory || milkCategory;
        if (categoryMismatch && detectedMilkCategory) {
            warnings.push(`SOURCE_CATEGORY_MISMATCH: Document appears to be ${detectedMilkCategory} milk (title/model detection), while target selection is ${input.milkCategoryHint}. Verify and switch category before saving Draft.`);
            warnings.push(`Model reported milkCategory=${detectedMilkCategory}; preserved requested milkCategory=${input.milkCategoryHint}.`);
        }
        else if (input.milkCategoryHint && payload.milkCategory && payload.milkCategory !== input.milkCategoryHint) {
            warnings.push(`Model reported milkCategory=${payload.milkCategory}; preserved requested milkCategory=${input.milkCategoryHint}.`);
        }
        if (axesMismatch) {
            warnings.push(`SOURCE_AXES_MISMATCH: Source document contains ${detectedAxesMode} axes, while target selection is ${input.targetAxesMode}. Do not invent missing Degree/SNF columns; verify before saving Draft.`);
        }
        else if (input.targetAxesMode && payload.axesMode && payload.axesMode !== input.targetAxesMode) {
            warnings.push(`Model reported axesMode=${payload.axesMode}; preserved requested axesMode=${input.targetAxesMode}.`);
        }
        // Heuristic non-mutating check for transposed FAT/SNF columns/rows (never swap silently)
        let heuristicAxisSuspect = false;
        if (validationAxesMode !== 'FAT_ONLY') {
            const pairedRows = payload.rows.filter((r) => typeof r.fat === 'number' &&
                Number.isFinite(r.fat) &&
                typeof r.snf === 'number' &&
                Number.isFinite(r.snf));
            if (pairedRows.length >= 3) {
                if (validationMilkCategory === 'COW') {
                    const allSwappedCow = pairedRows.every((r) => r.fat >= 7.0 && r.snf <= 6.5);
                    if (allSwappedCow) {
                        heuristicAxisSuspect = true;
                        warnings.push('AXIS_ORIENTATION_SUSPECT: Extracted COW cells show higher values in FAT (>=7.0) than SNF (<=6.5), suggesting rows and columns may have been transposed. Verify printed table headings manually.');
                    }
                }
                else {
                    const mostSnfTooLowForBuffalo = pairedRows.filter((r) => r.snf < 7.5 && r.fat >= 8.0 && r.fat <= 10.5)
                        .length >= Math.ceil(pairedRows.length * 0.7);
                    if (mostSnfTooLowForBuffalo) {
                        heuristicAxisSuspect = true;
                        warnings.push('AXIS_ORIENTATION_SUSPECT: Extracted BUFFALO SNF values (<7.5%) look lower than BUFFALO FAT column ranges (8.0-10.5), suggesting possible row/column transposition. Verify printed table headings manually.');
                    }
                }
            }
        }
        const axisOrientationUncertain = modelFlaggedAmbiguousAxis || heuristicAxisSuspect;
        const seenKeys = new Map();
        const cells = [];
        const cfg = input.measurementConfig;
        const fatMinBound = cfg?.fatMin ?? 1.0;
        const fatMaxBound = cfg?.fatMax ?? 15.0;
        const snfMinBound = cfg?.snfMin ?? 4.0;
        const snfMaxBound = cfg?.snfMax ?? 15.0;
        const degreeMinBound = cfg?.degreeMin ?? 15.0;
        const degreeMaxBound = cfg?.degreeMax ?? 45.0;
        payload.rows.forEach((row, index) => {
            const reasons = [];
            let status = 'VALID';
            const fat = row.fat !== undefined && row.fat !== null && Number.isFinite(row.fat) ? roundHalfUp(row.fat, 1) : null;
            const snf = validationAxesMode === 'FAT_ONLY'
                ? null
                : row.snf !== undefined && row.snf !== null && Number.isFinite(row.snf)
                    ? roundHalfUp(row.snf, 1)
                    : null;
            const degree = validationAxesMode === 'FAT_SNF_DEGREE'
                ? row.degree !== undefined && row.degree !== null && Number.isFinite(row.degree)
                    ? roundHalfUp(row.degree, 1)
                    : null
                : null;
            const rate = row.ratePerLiter !== undefined && row.ratePerLiter !== null && Number.isFinite(row.ratePerLiter)
                ? roundHalfUp(row.ratePerLiter, 2)
                : null;
            const conf = row.confidence !== undefined && row.confidence !== null && Number.isFinite(row.confidence)
                ? Number(row.confidence)
                : null;
            const isPlausibleTransposedAxisRow = axisOrientationUncertain &&
                validationAxesMode !== 'FAT_ONLY' &&
                fat !== null &&
                snf !== null &&
                (validationMilkCategory === 'COW'
                    ? snf >= 1.0 && snf <= 6.5 && fat >= 7.0 && fat <= snfMaxBound
                    : snf >= 4.0 && snf < 7.5 && fat >= 7.5 && fat <= snfMaxBound);
            if (fat === null) {
                status = 'INVALID';
                reasons.push('Missing Fat axis value');
            }
            else if (fat < fatMinBound || fat > fatMaxBound) {
                status = 'INVALID';
                reasons.push(`Fat ${fat}% outside allowed range [${fatMinBound}..${fatMaxBound}]`);
            }
            if (validationAxesMode !== 'FAT_ONLY') {
                if (snf === null) {
                    status = 'INVALID';
                    reasons.push('Missing SNF axis value');
                }
                else if (snf < snfMinBound || snf > snfMaxBound) {
                    if (isPlausibleTransposedAxisRow) {
                        if (status === 'VALID')
                            status = 'UNCERTAIN';
                        reasons.push(`SNF ${snf}% looks like transposed FAT column value — verify FAT vs SNF orientation manually`);
                    }
                    else {
                        status = 'INVALID';
                        reasons.push(`SNF ${snf}% outside allowed range [${snfMinBound}..${snfMaxBound}]`);
                    }
                }
            }
            if (validationAxesMode === 'FAT_SNF_DEGREE') {
                if (degree === null) {
                    status = 'INVALID';
                    reasons.push('Missing Degree (CLR) axis value');
                }
                else if (degree < degreeMinBound || degree > degreeMaxBound) {
                    status = 'INVALID';
                    reasons.push(`Degree ${degree} CLR outside allowed range [${degreeMinBound}..${degreeMaxBound}]`);
                }
            }
            if (rate === null) {
                if (status === 'VALID')
                    status = 'MISSING';
                reasons.push('Rate value missing or unreadable');
            }
            else if (rate <= 0 || rate > 500) {
                status = 'INVALID';
                reasons.push(`Rate ${rate} must be > 0 and <= 500`);
            }
            if (fat !== null && (validationAxesMode === 'FAT_ONLY' || snf !== null) && (validationAxesMode !== 'FAT_SNF_DEGREE' || degree !== null)) {
                const key = `${fat.toFixed(1)}|${snf !== null ? snf.toFixed(1) : 'NA'}|${degree !== null ? degree.toFixed(1) : 'NA'}`;
                if (seenKeys.has(key)) {
                    status = 'UNCERTAIN';
                    const coordLabel = validationAxesMode === 'FAT_ONLY'
                        ? `Fat ${fat.toFixed(1)}`
                        : validationAxesMode === 'FAT_SNF_DEGREE'
                            ? `Fat ${fat.toFixed(1)}, SNF ${snf.toFixed(1)}, Deg ${degree.toFixed(1)}`
                            : `Fat ${fat.toFixed(1)}, SNF ${snf.toFixed(1)}`;
                    reasons.push(`Duplicate axis coordinate (${coordLabel})`);
                }
                else {
                    seenKeys.set(key, index);
                }
            }
            // Never trust high confidence alone, ALWAYS flag low confidence or ambiguous axis orientation for manual verification
            if (status === 'VALID' && axisOrientationUncertain) {
                status = 'UNCERTAIN';
                reasons.push('Axis orientation flagged ambiguous/suspect — verify FAT vs SNF orientation manually');
            }
            else if (status === 'VALID' && conf !== null && conf < 0.85) {
                status = 'UNCERTAIN';
                reasons.push(`Low OCR confidence (${Math.round(conf * 100)}%) — verify against source chart`);
            }
            cells.push({
                id: `ocr-cell-${index + 1}`,
                fatPercentage: fat,
                snfPercentage: snf,
                degreePercentage: degree,
                ratePerUnit: rate,
                confidence: conf,
                status,
                reasons,
                rawText: row.rawText ?? null,
            });
        });
        const matrixCompleteness = analyzeRateMatrixCompleteness(cells, validationAxesMode, 20, expanded.expectedAxes ?? null);
        if (matrixCompleteness.missingCount > 0) {
            warnings.push(`MATRIX_INCOMPLETE: Expected ${matrixCompleteness.expectedCellCount} cell(s) (${matrixCompleteness.fatRowCount} Fat${validationAxesMode !== 'FAT_ONLY' ? ` × ${matrixCompleteness.snfColumnCount} SNF` : ''}${validationAxesMode === 'FAT_SNF_DEGREE' ? ` × ${matrixCompleteness.degreeValues.length} Degree` : ''}), got ${matrixCompleteness.actualCellCount} (${matrixCompleteness.missingCount} missing). Verify before saving Draft.`);
        }
        if (matrixCompleteness.duplicateCount > 0) {
            warnings.push(`MATRIX_DUPLICATES: Detected ${matrixCompleteness.duplicateCount} duplicate coordinate(s): ${matrixCompleteness.duplicateCoordinatesSample.slice(0, 5).join(', ')}. Resolve before saving Draft.`);
        }
        if (matrixCompleteness.unexpectedCoordinateCount > 0) {
            warnings.push(`MATRIX_UNEXPECTED_COORDINATES: Detected ${matrixCompleteness.unexpectedCoordinateCount} unexpected coordinate(s) outside expected headers.`);
        }
        const summary = {
            totalExtracted: cells.length,
            validCount: cells.filter((c) => c.status === 'VALID').length,
            uncertainCount: cells.filter((c) => c.status === 'UNCERTAIN').length,
            missingCount: cells.filter((c) => c.status === 'MISSING').length,
            invalidCount: cells.filter((c) => c.status === 'INVALID').length,
        };
        if (summary.uncertainCount > 0 || summary.missingCount > 0 || summary.invalidCount > 0) {
            warnings.push(`${summary.uncertainCount} uncertain, ${summary.missingCount} missing, and ${summary.invalidCount} invalid cell(s) require manual Admin review before saving as Draft.`);
        }
        return {
            provider: providerResp.provider || currentConfig.provider,
            modelId: resolvedModelId,
            milkCategory: input.milkCategoryHint || (detectedMilkCategory ?? 'COW'),
            axesMode: validationAxesMode,
            detectedMilkCategory,
            detectedAxesMode,
            targetMilkCategory: input.milkCategoryHint ?? undefined,
            targetAxesMode: input.targetAxesMode ?? undefined,
            categoryMismatch,
            axesMismatch,
            sourceDocumentTitle,
            printedEffectiveDate,
            matrixCompleteness,
            warnings,
            cells,
            summary,
            diagnostics: {
                provider: providerResp.provider || currentConfig.provider,
                providerHost: getActiveProviderHost(),
                modelId: resolvedModelId,
                primaryModelId: sanitizeSafeDiagnosticField(primaryModelId, 120) || null,
                fallbackModelUsed,
                protocolFallbackUsed,
                attemptedModels: [...attemptedModels],
                providerDurationMs: totalProviderDurationMs,
                totalDurationMs: Date.now() - startedAt,
                providerHttpStatus: providerResp.providerHttpStatus ?? 200,
                attemptNumber,
                maxAttempts,
                retryCount,
                timeoutLayer: null,
                failureLayer: null,
                retryable: false,
                streamed: providerResp.streamed ?? false,
                responseFormatUsed: providerResp.responseFormatUsed ?? null,
            },
        };
    }
}
export const visionOcrService = new VisionOcrService();
//# sourceMappingURL=VisionOcrProvider.js.map