import http from 'node:http';
import { app } from './app.js';
import { config } from './config/env.js';
import { tenantDbManager } from './infrastructure/database/TenantDatabaseManager.js';
import { biometricInferenceService } from './infrastructure/services/BiometricInferenceService.js';
import { shiftSessionScheduler } from './application/services/ShiftSessionScheduler.js';
import { platformSchedulerCoordinator } from './application/services/PlatformSchedulerCoordinator.js';
import { realtimePublisher } from './infrastructure/realtime/RealtimeEventPublisher.js';
import { logger } from './shared/logger/index.js';
let server = null;
export function startServer() {
    server = http.createServer(app);
    // Prevent Node's default 5s keepAliveTimeout from closing idle sockets before Render's proxy does
    // (which surfaces as ECONNRESET / HTTP 502 on client requests).
    server.keepAliveTimeout = 120_000;
    server.headersTimeout = 125_000;
    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            logger.fatal({ port: config.PORT }, `Port ${config.PORT} is already in use by another process. Please free port ${config.PORT} or configure a different PORT.`);
        }
        else {
            logger.fatal({ err }, 'Server error encountered during startup');
        }
        process.exit(1);
    });
    server.listen(config.PORT, '0.0.0.0', () => {
        logger.info({
            port: config.PORT,
            host: '0.0.0.0',
            env: config.NODE_ENV,
            apiBase: config.API_BASE_URL,
        }, 'DFarm Smart Dairy Backend Server started successfully');
        void tenantDbManager.initialize().then(() => {
            shiftSessionScheduler.start();
            void shiftSessionScheduler.reconcileAllTenantsOnce().catch(() => { });
            platformSchedulerCoordinator.start();
        }).catch((err) => {
            logger.error({ err }, 'Deferred TenantDatabaseManager startup initialization failed');
        });
        void biometricInferenceService
            .initialize()
            .then((ready) => {
            if (ready) {
                logger.info({ models: ['YuNet-2023mar', 'SFace-2021dec-INT8'] }, 'Biometric ONNX inference models warmed up and ready');
            }
            else {
                logger.warn({ reason: biometricInferenceService.getLoadError() }, 'Deferred biometric ONNX warm-up did not complete at startup');
            }
        })
            .catch((err) => {
            logger.warn({ err }, 'Deferred biometric ONNX warm-up encountered an error');
        });
    });
    return server;
}
export async function stopServer() {
    shiftSessionScheduler.stop();
    platformSchedulerCoordinator.stop();
    await realtimePublisher.destroy();
    return new Promise((resolve, reject) => {
        if (!server) {
            return resolve();
        }
        server.close(err => {
            if (err) {
                logger.error({ err }, 'Error during server shutdown');
                return reject(err);
            }
            logger.info('DFarm Backend Server closed gracefully');
            server = null;
            resolve();
        });
    });
}
function handleShutdown(signal) {
    logger.info({ signal }, 'Received termination signal, shutting down gracefully...');
    stopServer()
        .then(() => process.exit(0))
        .catch(() => process.exit(1));
}
// Only attach listeners if executed directly
if (process.argv[1]?.endsWith('server.js') || process.argv[1]?.endsWith('server.ts')) {
    process.on('SIGINT', () => handleShutdown('SIGINT'));
    process.on('SIGTERM', () => handleShutdown('SIGTERM'));
    process.on('unhandledRejection', (reason) => {
        logger.fatal({ reason }, 'Unhandled Promise Rejection');
    });
    process.on('uncaughtException', (err) => {
        logger.fatal({ err }, 'Uncaught Exception thrown');
        process.exit(1);
    });
    startServer();
}
//# sourceMappingURL=server.js.map