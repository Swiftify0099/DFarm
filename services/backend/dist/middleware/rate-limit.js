import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { config } from '../config/env.js';
import { ApiResponse } from '../shared/response/api-response.js';
const TELEMETRY_READ_PATH_REGEX = /^\/(dairy-admin\/(metrics|centers\/metrics|collections\/feed|sessions|participation|stations)|dashboard\/summary|reports\/(collection-trends|collections\/trends|participation)|notifications|devices|customers\/pending)/i;
function isAuthenticatedTelemetryRead(req) {
    if (req.method !== 'GET')
        return false;
    const authHeader = String(req.headers.authorization || '');
    if (!authHeader.startsWith('Bearer ') || authHeader.length < 16)
        return false;
    return TELEMETRY_READ_PATH_REGEX.test(req.path || '');
}
function sendRateLimitExceeded(res, windowMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil(windowMs / 1000));
    res.setHeader('Retry-After', String(retryAfterSeconds));
    return ApiResponse.error(res, 'RATE_LIMIT_EXCEEDED', 'Too many requests received from this client. Please slow down and try again later.', 429, { retryAfterSeconds });
}
export function createTelemetryRateLimiter(options) {
    const windowMs = options?.windowMs ?? config.RATE_LIMIT_WINDOW_MS;
    const defaultLimit = Math.max(config.RATE_LIMIT_MAX_REQUESTS * 3, 300);
    const effectiveLimit = options?.limit ?? (process.env['NODE_ENV'] === 'test' ? 10000 : defaultLimit);
    return rateLimit({
        windowMs,
        limit: effectiveLimit,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        keyGenerator: (req) => {
            const user = req.user;
            if (user?.userId) {
                return `telemetry:${user.organizationId || 'global'}:${user.userId}`;
            }
            return `telemetry:ip:${ipKeyGenerator(req.ip || '127.0.0.1')}`;
        },
        handler: (_req, res) => sendRateLimitExceeded(res, windowMs),
    });
}
export const rateLimiter = rateLimit({
    windowMs: config.RATE_LIMIT_WINDOW_MS,
    limit: process.env['NODE_ENV'] === 'test' ? 10000 : config.RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: (req) => isAuthenticatedTelemetryRead(req),
    handler: (_req, res) => sendRateLimitExceeded(res, config.RATE_LIMIT_WINDOW_MS),
});
export const authenticatedTelemetryRateLimiter = createTelemetryRateLimiter();
//# sourceMappingURL=rate-limit.js.map