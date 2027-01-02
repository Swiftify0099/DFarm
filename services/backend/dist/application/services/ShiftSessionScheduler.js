import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { PostgresShiftSessionRepository } from '../../infrastructure/repositories/PostgresShiftSessionRepository.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';
import { reconcileScheduledShiftSession } from '../use-cases/sessions/ShiftSessionUseCases.js';
import { logger } from '../../shared/logger/index.js';
import { SCHEDULER_JOB_LOCK_KEYS, schedulerLeaseService as defaultSchedulerLeaseService, } from './SchedulerLeaseService.js';
export const COLLECTION_ELIGIBLE_DEVICE_TYPES = ['COUNTER_TERMINAL', 'MOBILE_COLLECTOR'];
export const SHIFT_SCHEDULER_JOB_NAME = 'shiftSessionReconciliation';
/** Distinct from buyerSubscriptions (770104) to eliminate the Phase 24 lock key collision. */
export const SHIFT_SCHEDULER_ADVISORY_LOCK_KEY = SCHEDULER_JOB_LOCK_KEYS.shiftSessionReconciliation;
const DEFAULT_SWEEP_INTERVAL_MS = 60_000;
export class ShiftSessionScheduler {
    timer = null;
    activeSweep = null;
    sessionRepo = new PostgresShiftSessionRepository();
    leaseService;
    constructor(options) {
        this.leaseService = options?.leaseService ?? defaultSchedulerLeaseService;
    }
    start(intervalMs = DEFAULT_SWEEP_INTERVAL_MS) {
        if (this.timer || process.env['NODE_ENV'] === 'test') {
            return;
        }
        this.timer = setInterval(() => {
            void this.reconcileAllTenantsOnce().catch((err) => {
                logger.warn({ err }, 'Automatic shift reconciliation sweep encountered an error');
            });
        }, intervalMs);
        this.timer.unref?.();
        logger.info({ intervalMs }, 'Automatic ShiftSessionScheduler started');
    }
    stop() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
            logger.info('Automatic ShiftSessionScheduler stopped');
        }
        this.leaseService.abortActiveLeases('ShiftSessionScheduler stopped');
    }
    async reconcileAllTenantsOnce(now) {
        if (this.activeSweep) {
            return this.activeSweep;
        }
        this.activeSweep = this.executeSweep(now).finally(() => {
            this.activeSweep = null;
        });
        return this.activeSweep;
    }
    async executeSweep(now) {
        const summary = {
            dairiesChecked: 0,
            sessionsClosed: 0,
            sessionsOpened: 0,
            errors: 0,
            lockMode: 'LOCAL_SINGLE_FLIGHT',
            skippedDevices: 0,
        };
        const leaseResult = await this.leaseService.withDistributedLease({
            jobName: SHIFT_SCHEDULER_JOB_NAME,
            advisoryLockKey: SHIFT_SCHEDULER_ADVISORY_LOCK_KEY,
        }, async (leaseCtx) => {
            summary.lockMode = leaseCtx.lockMode;
            let orgRows = [];
            try {
                const controlDb = tenantDbManager.getControlPlaneDb();
                const res = await controlDb.query(`SELECT id FROM organizations WHERE status = 'ACTIVE';`);
                orgRows = res.rows;
            }
            catch (err) {
                logger.debug({ err }, 'ShiftSessionScheduler skipped sweep while control-plane DB is unavailable');
                return summary;
            }
            for (const org of orgRows) {
                if (leaseCtx.isOwnershipLost()) {
                    logger.warn({ jobName: SHIFT_SCHEDULER_JOB_NAME }, 'Stopping ShiftSessionScheduler sweep early after lease loss');
                    break;
                }
                if (leaseCtx.lockMode === 'DB_LEASE') {
                    const stillOwned = await leaseCtx.renewNow();
                    if (!stillOwned) {
                        break;
                    }
                }
                const orgId = org.id;
                if (!orgId || tenantDbManager.isPlatformFederationDairy(orgId)) {
                    continue;
                }
                summary.dairiesChecked++;
                try {
                    const tenantDb = await tenantDbManager.getStrictTenantDb(orgId);
                    const targets = new Map();
                    const openRes = await tenantDb.query(`SELECT center_id, device_identifier, opening_operator_id
               FROM kiosk_shift_sessions
               WHERE organization_id = $1 AND status = 'OPEN';`, [orgId]);
                    for (const row of openRes.rows) {
                        const dev = (row.device_identifier || 'KIOSK_MAIN').trim();
                        targets.set(`${row.center_id}::${dev}`, {
                            centerId: row.center_id,
                            deviceId: dev,
                            operatorId: row.opening_operator_id,
                        });
                    }
                    try {
                        const devRes = await tenantDb.query(`SELECT center_id, device_identifier, device_type
                 FROM devices
                 WHERE organization_id = $1
                   AND center_id IS NOT NULL
                   AND device_type IN ('COUNTER_TERMINAL', 'MOBILE_COLLECTOR')
                   AND status = 'ACTIVE'
                   AND COALESCE(is_blocked, FALSE) = FALSE
                   AND revoked_at IS NULL;`, [orgId]);
                        for (const d of devRes.rows) {
                            if (!COLLECTION_ELIGIBLE_DEVICE_TYPES.includes(String(d.device_type || '').toUpperCase())) {
                                summary.skippedDevices = (summary.skippedDevices || 0) + 1;
                                continue;
                            }
                            const dev = (d.device_identifier || 'KIOSK_MAIN').trim();
                            const key = `${d.center_id}::${dev}`;
                            if (!targets.has(key)) {
                                targets.set(key, {
                                    centerId: d.center_id,
                                    deviceId: dev,
                                    operatorId: null,
                                });
                            }
                        }
                    }
                    catch {
                        // devices table optional on minimal test schemas
                    }
                    if (targets.size === 0)
                        continue;
                    let fallbackOperatorId = null;
                    const staffRes = await tenantDb.query(`SELECT id FROM users
               WHERE organization_id = $1 AND status = 'ACTIVE'
                 AND role NOT IN ('FARMER_CUSTOMER', 'GUEST_FARMER', 'CUSTOMER')
               ORDER BY created_at ASC
               LIMIT 1;`, [orgId]);
                    fallbackOperatorId = staffRes.rows[0]?.id || null;
                    for (const target of targets.values()) {
                        if (leaseCtx.isOwnershipLost()) {
                            break;
                        }
                        const opId = target.operatorId || fallbackOperatorId;
                        if (!opId)
                            continue;
                        const result = await reconcileScheduledShiftSession(this.sessionRepo, {
                            organizationId: orgId,
                            centerId: target.centerId,
                            operatorId: opId,
                            operatorName: 'Auto Shift Scheduler',
                            deviceIdentifier: target.deviceId,
                            now,
                            autoOpenIfWindowActive: true,
                        });
                        if (result.autoClosedSession) {
                            summary.sessionsClosed++;
                            try {
                                const closed = result.autoClosedSession;
                                realtimePublisher.broadcast({
                                    eventId: `EVT-SESS-AUTOCLOSE-${closed.id}`,
                                    eventType: 'SESSION_CLOSED',
                                    schemaVersion: 1,
                                    organizationId: closed.organizationId,
                                    centerId: closed.centerId,
                                    entityId: closed.id,
                                    aggregateVersion: 1,
                                    occurredAt: closed.closedAt || new Date().toISOString(),
                                    publishedAt: new Date().toISOString(),
                                    payload: {
                                        sessionId: closed.id,
                                        sessionCode: closed.sessionCode,
                                        shift: closed.shift,
                                        businessDate: closed.businessDate,
                                        totalLiters: closed.totals.totalLiters,
                                        transactionCount: closed.totals.transactionCount,
                                        totalAmount: closed.totals.totalAmount,
                                        autoClosed: true,
                                    },
                                });
                            }
                            catch { }
                        }
                        if (result.autoOpenedNewSession && result.session) {
                            summary.sessionsOpened++;
                            try {
                                const opened = result.session;
                                realtimePublisher.broadcast({
                                    eventId: `EVT-SESS-OPEN-${opened.id}`,
                                    eventType: 'SESSION_OPENED',
                                    schemaVersion: 1,
                                    organizationId: opened.organizationId,
                                    centerId: opened.centerId,
                                    entityId: opened.id,
                                    aggregateVersion: 1,
                                    occurredAt: opened.openedAt,
                                    publishedAt: new Date().toISOString(),
                                    payload: {
                                        sessionId: opened.id,
                                        sessionCode: opened.sessionCode,
                                        shift: opened.shift,
                                        businessDate: opened.businessDate,
                                        operatorName: opened.openingOperatorName,
                                        deviceIdentifier: opened.deviceIdentifier,
                                        autoOpened: true,
                                    },
                                });
                            }
                            catch { }
                        }
                    }
                }
                catch (err) {
                    summary.errors++;
                    logger.debug({ err, organizationId: orgId }, 'ShiftSessionScheduler tenant reconciliation failed');
                }
            }
            return summary;
        });
        if (!leaseResult.executed) {
            logger.debug({ jobName: SHIFT_SCHEDULER_JOB_NAME, advisoryLockKey: SHIFT_SCHEDULER_ADVISORY_LOCK_KEY }, 'Skipped automatic shift reconciliation sweep held by sibling backend instance');
            return { ...summary, lockMode: 'SKIPPED_LOCKED' };
        }
        return leaseResult.result ?? summary;
    }
}
export const shiftSessionScheduler = new ShiftSessionScheduler();
//# sourceMappingURL=ShiftSessionScheduler.js.map