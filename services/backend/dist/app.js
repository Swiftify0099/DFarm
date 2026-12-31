import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { logger } from './shared/logger/index.js';
import { corsOptions } from './config/cors.js';
import { rateLimiter } from './middleware/rate-limit.js';
import { requestContextMiddleware } from './middleware/request-context.js';
import { notFoundHandler } from './middleware/not-found.js';
import { errorHandler } from './middleware/error-handler.js';
import { cleanApiRouter } from './presentation/routes/index.js';
import { cleanErrorHandler } from './presentation/middleware/error-handler.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { renderAccountDeletionClientJs, renderAccountDeletionHtml, renderPrivacyPolicyHtml, renderPublicHomeHtml, } from './presentation/pages/publicPages.js';
export function createApp() {
    const app = express();
    // Trust Render / Cloudflare reverse-proxy X-Forwarded-For headers for accurate rate-limiting IP resolution
    app.set('trust proxy', 1);
    app.use(helmet({
        crossOriginResourcePolicy: { policy: 'cross-origin' },
        referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }));
    app.use(cors(corsOptions));
    const captureRawBody = (req, _res, buf) => {
        req.rawBody = buf;
    };
    const largeJsonParser = express.json({ limit: '16mb', verify: captureRawBody });
    const defaultJsonParser = express.json({ limit: '1mb', verify: captureRawBody });
    // Restrict 16mb JSON payloads strictly to approved OCR / media / biometric / offline bulk-sync endpoints (DA-SEC-009)
    app.use([
        '/api/v1/rate-charts',
        '/api/v1/dairy-store',
        '/api/v1/platform/central-store',
        '/api/v1/support',
        '/api/v1/collections',
        '/api/v1/sync',
        '/api/v1/customers',
        '/api/v1/identification',
    ], largeJsonParser);
    app.use(defaultJsonParser);
    app.use(requestContextMiddleware);
    if (process.env['NODE_ENV'] !== 'test') {
        app.use(pinoHttp({
            logger,
            serializers: {
                req(req) {
                    if (req.url && typeof req.url === 'string') {
                        req.url = req.url.replace(/([?&](token|ticket|sseToken|accessToken|secret|key)=)[^&]+/gi, '$1[REDACTED]');
                    }
                    return req;
                },
            },
        }));
    }
    // Root welcome route for browser, Google crawler, & platform API checks
    app.get('/', (req, res) => {
        const acceptHeader = String(req.headers['accept'] || '').toLowerCase();
        const wantsHtml = acceptHeader.includes('text/html') && !acceptHeader.includes('application/json');
        if (wantsHtml) {
            res.type('html').send(renderPublicHomeHtml());
            return;
        }
        res.json({
            success: true,
            service: 'DFarm Smart Dairy API',
            status: 'UP',
            health: '/health/live',
            privacyPolicy: '/privacy',
            timestamp: new Date().toISOString(),
        });
    });
    // Public Privacy Policy & Account Deletion routes (Play Store & OAuth compliance checks)
    app.get(['/privacy', '/privacy-policy'], (_req, res) => {
        res.type('html').send(renderPrivacyPolicyHtml());
    });
    app.get(['/account-deletion', '/delete-account'], (_req, res) => {
        res.type('html').send(renderAccountDeletionHtml());
    });
    app.get('/account-deletion.js', (_req, res) => {
        res.type('application/javascript; charset=utf-8').send(renderAccountDeletionClientJs());
    });
    // Health routes (no rate-limit to avoid blocking orchestrator liveness probes)
    app.use('/health', healthRoutes);
    app.use('/api/v1/health', healthRoutes);
    // Rate limiter for API routes
    app.use('/api/v1', rateLimiter);
    // 1. Clean Architecture Primary API Router (All consolidated API v1 endpoints)
    app.use('/api/v1', cleanApiRouter);
    // 2. Canonical v1 non-login Auth Mounts (/me, /centers, /otp/send, /otp/verify)
    // Legacy /api/users/auth and /api/auth passwordless compatibility mounts are permanently removed (DF-001)
    app.use('/api/v1/auth', authRoutes);
    // 404 & Error handlers
    app.use(cleanErrorHandler);
    app.use(notFoundHandler);
    app.use(errorHandler);
    return app;
}
export const app = createApp();
//# sourceMappingURL=app.js.map