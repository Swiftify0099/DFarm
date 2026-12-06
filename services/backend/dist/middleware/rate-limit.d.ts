export declare function createTelemetryRateLimiter(options?: {
    windowMs?: number;
    limit?: number;
}): import("express-rate-limit").RateLimitRequestHandler;
export declare const rateLimiter: import("express-rate-limit").RateLimitRequestHandler;
export declare const authenticatedTelemetryRateLimiter: import("express-rate-limit").RateLimitRequestHandler;
//# sourceMappingURL=rate-limit.d.ts.map