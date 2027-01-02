import crypto from 'node:crypto';
import os from 'node:os';
import pg from 'pg';
import { config } from '../../config/env.js';
import { db as defaultDb } from '../../infrastructure/database/PostgresPool.js';
import { logger } from '../../shared/logger/index.js';
/**
 * Unique, collision-free job definitions and legacy advisory lock keys.
 * Key 770104 belongs exclusively to `buyerSubscriptions`; `shiftSessionReconciliation`
 * uses 770107 so no two scheduled jobs ever share a lock identity.
 */
export const SCHEDULER_JOB_LOCK_KEYS = {
    accountDeletionOverdue: 770101,
    notificationRetries: 770102,
    dairyOperationsSweep: 770103,
    buyerSubscriptions: 770104,
    buyerExpiredReservations: 770105,
    buyerStockCompensations: 770106,
    shiftSessionReconciliation: 770107,
};
export class SchedulerLeaseLostError extends Error {
    jobName;
    ownerToken;
    fencingToken;
    constructor(jobName, ownerToken, fencingToken, reason = 'lease ownership lost') {
        super(`Scheduler lease lost for ${jobName} (fencingToken=${fencingToken}): ${reason}`);
        this.name = 'SchedulerLeaseLostError';
        this.jobName = jobName;
        this.ownerToken = ownerToken;
        this.fencingToken = fencingToken;
    }
}
const DEFAULT_LEASE_DURATION_MS = 60_000;
const MIN_LEASE_DURATION_MS = 1_000;
const MIN_HEARTBEAT_INTERVAL_MS = 250;
/**
 * Checks whether a PostgreSQL connection URL appears to be a transaction-mode
 * pooler (e.g., Supabase PgBouncer port 6543 or `pgbouncer=true`).
 * Never logs or returns the URL itself.
 */
export function isTransactionPoolerUrl(rawUrl) {
    if (!rawUrl || !rawUrl.trim())
        return false;
    try {
        const parsed = new URL(rawUrl);
        if (parsed.port === '6543')
            return true;
        const pgbouncer = parsed.searchParams.get('pgbouncer');
        if (pgbouncer && ['true', '1', 'yes'].includes(pgbouncer.trim().toLowerCase())) {
            return true;
        }
        return false;
    }
    catch {
        return false;
    }
}
/**
 * Returns a verified non-transaction-pooled session URL if available (for fallback
 * pinned-client advisory locks only when migration 091 has not been applied yet).
 * Never exposes URL credentials.
 */
export function resolveSessionCapablePostgresUrl(explicitDirectUrl) {
    const candidates = [explicitDirectUrl, config.DIRECT_URL, config.CENTRAL_DATABASE_URL, config.DATABASE_URL];
    for (const candidate of candidates) {
        if (!candidate || !candidate.trim())
            continue;
        if (!isTransactionPoolerUrl(candidate)) {
            return candidate;
        }
    }
    return null;
}
/**
 * PgBouncer-safe distributed job lease service.
 *
 * Primary strategy: Atomic PostgreSQL lease table (`scheduler_job_leases`) with:
 * - Single-statement `INSERT ... ON CONFLICT ... DO UPDATE ... WHERE lease_expires_at <= NOW()`
 * - Monotonically increasing `fencing_token`
 * - Periodic heartbeat renewal while work executes
 * - Owner- & fencing-checked release (preserves row so fencing_token never regresses)
 * - Immediate ownership-loss signaling via AbortSignal & `assertOwnership()`
 *
 * Fallback strategy (when migration 091 table is missing, e.g. PG error 42P01):
 * - If a verified non-transaction-pooled session URL is available, pins a single dedicated
 *   `pg.Client` and acquires/releases `pg_try_advisory_lock`/`pg_advisory_unlock` strictly
 *   on that exact same client. NEVER runs session advisory locks over pooled `db.query()`.
 * - In test/pg-mem environments without the table, falls back to `LOCAL_SINGLE_FLIGHT`.
 */
export class SchedulerLeaseService {
    queryDb;
    instanceId;
    defaultLeaseDurationMs;
    defaultHeartbeatIntervalMs;
    explicitDirectUrl;
    allowLocalFallbackWhenMissing;
    activeAbortControllers = new Set();
    missingTableWarned = false;
    constructor(options) {
        this.queryDb = options?.db ?? defaultDb;
        this.instanceId = options?.instanceId ?? `${os.hostname()}-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
        this.defaultLeaseDurationMs = Math.max(MIN_LEASE_DURATION_MS, options?.leaseDurationMs ?? DEFAULT_LEASE_DURATION_MS);
        this.defaultHeartbeatIntervalMs = options?.heartbeatIntervalMs;
        this.explicitDirectUrl = options?.directSessionUrl;
        this.allowLocalFallbackWhenMissing =
            options?.allowLocalFallbackWhenLeaseTableMissing ?? true;
    }
    abortActiveLeases(reason = 'scheduler stopping') {
        for (const controller of this.activeAbortControllers) {
            try {
                controller.abort(new Error(reason));
            }
            catch {
                // ignore
            }
        }
    }
    async withDistributedLease(params, work) {
        const jobName = params.jobName.trim();
        const leaseDurationMs = Math.max(MIN_LEASE_DURATION_MS, params.leaseDurationMs ?? this.defaultLeaseDurationMs);
        const heartbeatIntervalMs = Math.max(MIN_HEARTBEAT_INTERVAL_MS, params.heartbeatIntervalMs ??
            this.defaultHeartbeatIntervalMs ??
            Math.floor(leaseDurationMs / 3));
        const ownerToken = `${this.instanceId}:${crypto.randomUUID()}`;
        const abortController = new AbortController();
        this.activeAbortControllers.add(abortController);
        try {
            // 1. Primary path: Atomic DB lease compatible with PgBouncer transaction pooler (:6543)
            const acquireAttempt = await this.tryAcquireDbLease(jobName, ownerToken, leaseDurationMs);
            if (acquireAttempt.status === 'SKIPPED_LOCKED') {
                logger.debug({ jobName, advisoryLockKey: params.advisoryLockKey }, 'Skipped scheduled job held by another backend instance lease');
                return {
                    executed: false,
                    lockMode: 'SKIPPED_LOCKED',
                };
            }
            if (acquireAttempt.status === 'ACQUIRED') {
                const fencingToken = acquireAttempt.fencingToken;
                let ownershipLost = false;
                let renewalInFlight = null;
                let heartbeatStopped = false;
                const markLost = (reason) => {
                    if (ownershipLost)
                        return;
                    ownershipLost = true;
                    heartbeatStopped = true;
                    logger.warn({ jobName, ownerToken, fencingToken, reason }, 'Scheduler lease ownership lost; halting new work for this run');
                    try {
                        abortController.abort(new SchedulerLeaseLostError(jobName, ownerToken, fencingToken, reason));
                    }
                    catch {
                        // ignore
                    }
                };
                const renewOnce = async () => {
                    if (heartbeatStopped || ownershipLost)
                        return false;
                    if (renewalInFlight)
                        return renewalInFlight;
                    let p;
                    p = (async () => {
                        try {
                            const renewed = await this.renewDbLease(jobName, ownerToken, fencingToken, leaseDurationMs);
                            if (!renewed) {
                                markLost('lease expired or reassigned to another owner');
                                return false;
                            }
                            return true;
                        }
                        catch (err) {
                            markLost(`lease renewal failed: ${String(err?.message || err)}`);
                            return false;
                        }
                        finally {
                            if (renewalInFlight === p) {
                                renewalInFlight = null;
                            }
                        }
                    })();
                    renewalInFlight = p;
                    return p;
                };
                const heartbeatTimer = setInterval(() => {
                    void renewOnce();
                }, heartbeatIntervalMs);
                heartbeatTimer.unref?.();
                const ctx = {
                    jobName,
                    ownerToken,
                    fencingToken,
                    lockMode: 'DB_LEASE',
                    signal: abortController.signal,
                    isOwnershipLost: () => ownershipLost || abortController.signal.aborted,
                    assertOwnership: () => {
                        if (ownershipLost) {
                            throw new SchedulerLeaseLostError(jobName, ownerToken, fencingToken, 'ownership already lost');
                        }
                        if (abortController.signal.aborted) {
                            throw abortController.signal.reason instanceof Error
                                ? abortController.signal.reason
                                : new SchedulerLeaseLostError(jobName, ownerToken, fencingToken, 'lease aborted');
                        }
                    },
                    renewNow: renewOnce,
                };
                try {
                    const result = await work(ctx);
                    return {
                        executed: true,
                        lockMode: 'DB_LEASE',
                        fencingToken,
                        ownerToken,
                        ownershipLost,
                        result,
                    };
                }
                finally {
                    heartbeatStopped = true;
                    clearInterval(heartbeatTimer);
                    const pendingRenewal = renewalInFlight;
                    if (pendingRenewal) {
                        await pendingRenewal.catch(() => { });
                    }
                    if (!ownershipLost) {
                        await this.releaseDbLease(jobName, ownerToken, fencingToken).catch((err) => {
                            logger.warn({ jobName, ownerToken, fencingToken, err }, 'Failed releasing scheduler DB lease cleanly');
                        });
                    }
                }
            }
            // 2. Fallback path: migration 091 table not yet applied (PG 42P01) or unsupported in pg-mem
            const directSessionUrl = process.env['NODE_ENV'] === 'test' && this.explicitDirectUrl === undefined
                ? null
                : resolveSessionCapablePostgresUrl(this.explicitDirectUrl);
            if (acquireAttempt.status === 'TABLE_MISSING' && directSessionUrl) {
                return await this.runWithPinnedSessionAdvisoryLock({
                    jobName,
                    advisoryLockKey: params.advisoryLockKey,
                    ownerToken,
                    sessionUrl: directSessionUrl,
                    abortController,
                }, work);
            }
            if (!this.allowLocalFallbackWhenMissing) {
                throw new Error(`Scheduler lease unavailable for ${jobName} (${acquireAttempt.reason || acquireAttempt.status}). Apply migration 091_scheduler_job_leases.sql.`);
            }
            if (!this.missingTableWarned && process.env['NODE_ENV'] !== 'test') {
                this.missingTableWarned = true;
                logger.error({ jobName, status: acquireAttempt.status, reason: acquireAttempt.reason }, 'scheduler_job_leases unavailable and no session-capable PostgreSQL URL configured; refusing unsafe pooled advisory lock and falling back to LOCAL_SINGLE_FLIGHT. Apply migration 091_scheduler_job_leases.sql.');
            }
            const localCtx = {
                jobName,
                ownerToken,
                fencingToken: '0',
                lockMode: 'LOCAL_SINGLE_FLIGHT',
                signal: abortController.signal,
                isOwnershipLost: () => abortController.signal.aborted,
                assertOwnership: () => {
                    if (abortController.signal.aborted) {
                        throw abortController.signal.reason instanceof Error
                            ? abortController.signal.reason
                            : new SchedulerLeaseLostError(jobName, ownerToken, '0', 'scheduler stopped');
                    }
                },
                renewNow: async () => !abortController.signal.aborted,
            };
            const result = await work(localCtx);
            return {
                executed: true,
                lockMode: 'LOCAL_SINGLE_FLIGHT',
                ownerToken,
                ownershipLost: false,
                result,
            };
        }
        finally {
            this.activeAbortControllers.delete(abortController);
        }
    }
    async tryAcquireDbLease(jobName, ownerToken, leaseDurationMs) {
        try {
            const res = await this.queryDb.query(`INSERT INTO scheduler_job_leases (
           job_name, owner_token, fencing_token, lease_expires_at, heartbeat_at, acquired_at, updated_at
         )
         VALUES (
           $1,
           $2,
           1,
           NOW() + ($3::double precision * INTERVAL '1 millisecond'),
           NOW(),
           NOW(),
           NOW()
         )
         ON CONFLICT (job_name) DO UPDATE
         SET owner_token = EXCLUDED.owner_token,
             fencing_token = scheduler_job_leases.fencing_token + 1,
             lease_expires_at = NOW() + ($3::double precision * INTERVAL '1 millisecond'),
             heartbeat_at = NOW(),
             acquired_at = NOW(),
             updated_at = NOW()
         WHERE scheduler_job_leases.lease_expires_at <= NOW()
         RETURNING fencing_token;`, [jobName, ownerToken, leaseDurationMs]);
            if (!res.rows || res.rows.length === 0) {
                return { status: 'SKIPPED_LOCKED' };
            }
            return {
                status: 'ACQUIRED',
                fencingToken: String(res.rows[0].fencing_token),
            };
        }
        catch (err) {
            const code = String(err?.code || '');
            const msg = String(err?.message || '');
            if (code === '42P01' || /relation "scheduler_job_leases" does not exist/i.test(msg)) {
                return { status: 'TABLE_MISSING', reason: msg || 'scheduler_job_leases table missing' };
            }
            // pg-mem may reject interval arithmetic or cast syntax; surface cleanly for test fallback.
            if (process.env['NODE_ENV'] === 'test' && /cannot cast|syntax error|not supported|interval/i.test(msg)) {
                return { status: 'UNAVAILABLE', reason: msg };
            }
            throw err;
        }
    }
    async renewDbLease(jobName, ownerToken, fencingToken, leaseDurationMs) {
        const res = await this.queryDb.query(`UPDATE scheduler_job_leases
       SET lease_expires_at = NOW() + ($4::double precision * INTERVAL '1 millisecond'),
           heartbeat_at = NOW(),
           updated_at = NOW()
       WHERE job_name = $1
         AND owner_token = $2
         AND fencing_token = $3::bigint
         AND lease_expires_at > NOW()
       RETURNING fencing_token;`, [jobName, ownerToken, fencingToken, leaseDurationMs]);
        return Boolean(res.rows && res.rows.length > 0);
    }
    async releaseDbLease(jobName, ownerToken, fencingToken) {
        await this.queryDb.query(`UPDATE scheduler_job_leases
       SET lease_expires_at = NOW() - INTERVAL '1 millisecond',
           updated_at = NOW()
       WHERE job_name = $1
         AND owner_token = $2
         AND fencing_token = $3::bigint
         AND lease_expires_at > NOW();`, [jobName, ownerToken, fencingToken]);
    }
    /**
     * Verified session-pinned advisory lock fallback (ONLY used when migration 091 table
     * has not been applied yet AND a non-transaction-pooled PostgreSQL URL is configured).
     * Acquires, holds, and releases on the exact same dedicated pg.Client connection.
     */
    async runWithPinnedSessionAdvisoryLock(params, work) {
        const isRemote = !params.sessionUrl.includes('127.0.0.1') && !params.sessionUrl.includes('localhost');
        const shouldEnableSsl = config.DATABASE_TLS_MODE === 'disable'
            ? false
            : config.DATABASE_TLS_MODE === 'require' ||
                isRemote ||
                params.sessionUrl.includes('sslmode=require') ||
                params.sessionUrl.includes('supabase.');
        const client = new pg.Client({
            connectionString: params.sessionUrl,
            connectionTimeoutMillis: 10_000,
            ssl: shouldEnableSsl ? { rejectUnauthorized: false } : undefined,
        });
        let connectionLost = false;
        const onError = (err) => {
            connectionLost = true;
            logger.warn({ jobName: params.jobName, advisoryLockKey: params.advisoryLockKey, err: err.message }, 'Dedicated advisory-lock PostgreSQL client lost connection');
            params.abortController.abort(new SchedulerLeaseLostError(params.jobName, params.ownerToken, '0', 'dedicated session connection lost'));
        };
        client.on('error', onError);
        let locked = false;
        try {
            await client.connect();
            const lockRes = await client.query(`SELECT pg_try_advisory_lock($1) AS locked;`, [params.advisoryLockKey]);
            locked = Boolean(lockRes.rows[0]?.locked);
            if (!locked) {
                return {
                    executed: false,
                    lockMode: 'SKIPPED_LOCKED',
                };
            }
            const ctx = {
                jobName: params.jobName,
                ownerToken: params.ownerToken,
                fencingToken: String(params.advisoryLockKey),
                lockMode: 'PINNED_PG_ADVISORY_LOCK',
                signal: params.abortController.signal,
                isOwnershipLost: () => connectionLost || params.abortController.signal.aborted,
                assertOwnership: () => {
                    if (connectionLost) {
                        throw new SchedulerLeaseLostError(params.jobName, params.ownerToken, String(params.advisoryLockKey), 'dedicated session connection lost');
                    }
                    if (params.abortController.signal.aborted) {
                        throw params.abortController.signal.reason instanceof Error
                            ? params.abortController.signal.reason
                            : new SchedulerLeaseLostError(params.jobName, params.ownerToken, String(params.advisoryLockKey), 'scheduler stopped');
                    }
                },
                renewNow: async () => {
                    if (connectionLost)
                        return false;
                    try {
                        await client.query('SELECT 1;');
                        return true;
                    }
                    catch {
                        connectionLost = true;
                        params.abortController.abort(new SchedulerLeaseLostError(params.jobName, params.ownerToken, String(params.advisoryLockKey), 'dedicated session ping failed'));
                        return false;
                    }
                },
            };
            const result = await work(ctx);
            return {
                executed: true,
                lockMode: 'PINNED_PG_ADVISORY_LOCK',
                fencingToken: String(params.advisoryLockKey),
                ownerToken: params.ownerToken,
                ownershipLost: connectionLost,
                result,
            };
        }
        finally {
            if (locked && !connectionLost) {
                await client
                    .query(`SELECT pg_advisory_unlock($1);`, [params.advisoryLockKey])
                    .catch(() => { });
            }
            client.off('error', onError);
            await client.end().catch(() => { });
        }
    }
}
export const schedulerLeaseService = new SchedulerLeaseService();
//# sourceMappingURL=SchedulerLeaseService.js.map