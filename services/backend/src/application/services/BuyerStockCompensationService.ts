import crypto from 'node:crypto';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { logger } from '../../shared/logger/index.js';
import { BadRequestError } from '../../shared/errors/app-error.js';
import { buyerNotificationService } from './BuyerNotificationService.js';

export type StockCompensationType = 'CHECKOUT_ROLLBACK' | 'RESERVATION_RELEASE';
export type StockCompensationSourceType = 'DAIRY_STORE' | 'DFARM_STORE';
export type StockCompensationStatus = 'PENDING' | 'RETRYING' | 'COMPLETED' | 'PERMANENT_FAILURE';
export type StockCompensationEventType =
  | 'INTENT_CREATED'
  | 'ATTEMPT_STARTED'
  | 'VERSION_CONFLICT_RETRY'
  | 'RETRY_SCHEDULED'
  | 'COMPLETED'
  | 'RECONCILED_ALREADY_APPLIED'
  | 'PERMANENT_FAILURE';

export interface StockCompensationJobInput {
  idempotencyKey: string;
  compensationType: StockCompensationType;
  sourceType: StockCompensationSourceType;
  organizationId: string | null;
  productId: string;
  quantity: string | number;
  sellerOrderId?: string | null;
  reservationId?: string | null;
  checkoutIdempotencyKey?: string | null;
  reason: string;
  maxAttempts?: number;
}

export interface StockCompensationExecutionResult {
  jobId: string;
  idempotencyKey: string;
  status: StockCompensationStatus | 'LOCKED_BY_OTHER' | 'NOT_FOUND';
  executed: boolean;
  alreadyApplied: boolean;
  movementId: string | null;
  versionConflicts: number;
  errorClass?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

export interface StockCompensationSummary {
  pending: number;
  retrying: number;
  permanentFailure: number;
  completed: number;
  unresolved: number;
}

const DEFAULT_MAX_ATTEMPTS = 8;
const DEFAULT_MAX_VERSION_RETRIES = 5;
const STALE_LOCK_SECONDS = 30;
const BASE_BACKOFF_MS = 30_000;
const MAX_BACKOFF_MS = 30 * 60_000;
const VERSION_CONFLICT_BASE_BACKOFF_MS = 5_000;

/**
 * Exact fixed-point conversion to integer milli-units (NUMERIC(12,3) -> 1 unit = 1000 milli-units).
 * Avoids IEEE-754 floating-point drift across stock deductions, restorations, and reconciliation.
 */
export function toMilliUnits(raw: string | number | bigint | null | undefined): bigint {
  if (typeof raw === 'bigint') return raw;
  const s = String(raw ?? '0').trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(s)) {
    throw new BadRequestError(`Invalid numeric stock quantity '${s}'.`, 'INVALID_QUANTITY');
  }
  const neg = s.startsWith('-');
  const unsigned = neg ? s.slice(1) : s;
  const [intPart = '0', fracRaw = ''] = unsigned.split('.');
  const fracPadded = (fracRaw + '000').slice(0, 3);
  const extraDigit = fracRaw.length > 3 ? Number(fracRaw[3]) : 0;
  let milli = BigInt(intPart) * 1000n + BigInt(fracPadded);
  if (extraDigit >= 5) {
    milli += 1n;
  }
  return neg ? -milli : milli;
}

export function fromMilliUnits(milli: bigint): string {
  const neg = milli < 0n;
  const abs = neg ? -milli : milli;
  const whole = abs / 1000n;
  const frac = String(abs % 1000n).padStart(3, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

export function parsePositiveMilliUnits(raw: string | number | bigint): bigint {
  const milli = toMilliUnits(raw);
  if (milli <= 0n) {
    throw new BadRequestError(`Stock compensation quantity must be positive (got ${fromMilliUnits(milli)}).`, 'INVALID_QUANTITY');
  }
  return milli;
}

export class StockVersionConflictError extends Error {
  public readonly code = 'STOCK_VERSION_CONFLICT';
  constructor(message: string) {
    super(message);
    this.name = 'StockVersionConflictError';
  }
}

class DuplicateMovementSentinel extends Error {
  constructor(public readonly idempotencyKey: string) {
    super(`DUPLICATE_STOCK_MOVEMENT:${idempotencyKey}`);
    this.name = 'DuplicateMovementSentinel';
  }
}

class VersionConflictSentinel extends Error {
  constructor(public readonly productId: string, public readonly expectedVersion: number) {
    super(`VERSION_CONFLICT:${productId}@v${expectedVersion}`);
    this.name = 'VersionConflictSentinel';
  }
}

class PermanentCompensationError extends Error {
  constructor(
    public readonly errorClass: string,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'PermanentCompensationError';
  }
}

export function classifyCompensationError(err: any): {
  errorClass: string;
  errorCode: string;
  errorMessage: string;
  retryable: boolean;
} {
  if (err instanceof PermanentCompensationError) {
    return {
      errorClass: err.errorClass,
      errorCode: err.code,
      errorMessage: err.message.slice(0, 500),
      retryable: false,
    };
  }
  const code = String(err?.code || '').trim();
  const msg = String(err?.message || 'Unknown stock compensation failure').slice(0, 500);
  const lower = msg.toLowerCase();

  if (err instanceof StockVersionConflictError || code === 'STOCK_VERSION_CONFLICT') {
    return { errorClass: 'VERSION_CONFLICT', errorCode: 'STOCK_VERSION_CONFLICT', errorMessage: msg, retryable: true };
  }
  if (code === '40001' || code === '40P01' || /rollback|serialization|deadlock/.test(lower)) {
    return { errorClass: 'TRANSACTION_ROLLBACK', errorCode: code || 'TX_ROLLBACK', errorMessage: msg, retryable: true };
  }
  if (
    code === 'ETIMEDOUT' ||
    code === '57014' ||
    /timeout|timed out|statement timeout|connection timeout/.test(lower)
  ) {
    return { errorClass: 'TIMEOUT', errorCode: code || 'DB_TIMEOUT', errorMessage: msg, retryable: true };
  }
  if (
    ['ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET', 'EPIPE', '57P01', '57P02', '57P03', '08000', '08001', '08003', '08004', '08006'].includes(code) ||
    /unavailable|disconnected|connection.*refused|connection.*terminated|tenant.*down|db.*down/.test(lower)
  ) {
    return { errorClass: 'CONNECTION_UNAVAILABLE', errorCode: code || 'DB_UNAVAILABLE', errorMessage: msg, retryable: true };
  }
  if (['42P01', '42703', '23502', '23503', '23514', '22P02'].includes(code)) {
    return { errorClass: 'SCHEMA_OR_CONSTRAINT', errorCode: code, errorMessage: msg, retryable: false };
  }
  return { errorClass: 'UNKNOWN_DB_ERROR', errorCode: code || 'UNKNOWN', errorMessage: msg, retryable: true };
}

function computeBackoffMs(errorClass: string, attemptCount: number): number {
  const exp = Math.max(0, attemptCount - 1);
  const base = errorClass === 'VERSION_CONFLICT' ? VERSION_CONFLICT_BASE_BACKOFF_MS : BASE_BACKOFF_MS;
  return Math.min(base * Math.pow(2, exp), MAX_BACKOFF_MS);
}

function validateOwnershipScope(sourceType: StockCompensationSourceType, organizationId: string | null): void {
  if (sourceType === 'DAIRY_STORE' && (!organizationId || !String(organizationId).trim())) {
    throw new PermanentCompensationError(
      'OWNERSHIP_MISMATCH',
      'MISSING_DAIRY_ORG_ID',
      'DAIRY_STORE stock compensation requires a non-empty organizationId.'
    );
  }
  if (sourceType === 'DFARM_STORE' && organizationId !== null && organizationId !== undefined && String(organizationId).trim() !== '') {
    throw new PermanentCompensationError(
      'OWNERSHIP_MISMATCH',
      'UNEXPECTED_CENTRAL_ORG_ID',
      'DFARM_STORE stock compensation must have organizationId = null.'
    );
  }
}

export class BuyerStockCompensationService {
  private readonly workerId = `worker-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;

  private async recordEvent(
    executor: { query: (sql: string, params?: any[]) => Promise<any> },
    params: {
      jobId: string;
      idempotencyKey: string;
      eventType: StockCompensationEventType;
      attemptNumber?: number;
      errorClass?: string | null;
      errorCode?: string | null;
      errorMessage?: string | null;
      movementId?: string | null;
      details?: Record<string, unknown>;
    }
  ): Promise<void> {
    await executor.query(
      `INSERT INTO buyer_stock_compensation_events (
         job_id, idempotency_key, event_type, attempt_number,
         error_class, error_code, error_message, movement_id, details_json
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb);`,
      [
        params.jobId,
        params.idempotencyKey,
        params.eventType,
        params.attemptNumber ?? 0,
        params.errorClass ?? null,
        params.errorCode ?? null,
        params.errorMessage ? params.errorMessage.slice(0, 500) : null,
        params.movementId ?? null,
        JSON.stringify(params.details || {}),
      ]
    );
  }

  /**
   * Durably persists a stock compensation intent (idempotent on `idempotencyKey`).
   * May participate in an existing control-plane transaction client (for atomic
   * reservation release + intent staging) or execute directly on the pool (for
   * checkout rollback after a control-plane transaction error).
   */
  public async stageCompensationIntent(
    input: StockCompensationJobInput,
    executor: { query: (sql: string, params?: any[]) => Promise<any> } = db
  ): Promise<{ job: any; created: boolean }> {
    validateOwnershipScope(input.sourceType, input.organizationId);
    const qtyMilli = parsePositiveMilliUnits(input.quantity);
    const qtyStr = fromMilliUnits(qtyMilli);
    const cleanKey = String(input.idempotencyKey || '').trim();
    if (!cleanKey || cleanKey.length > 160) {
      throw new BadRequestError('Compensation idempotencyKey must be 1–160 chars.', 'INVALID_IDEMPOTENCY_KEY');
    }
    const maxAttempts = Math.max(1, Math.min(25, Number(input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS)));
    const orgId = input.sourceType === 'DFARM_STORE' ? null : input.organizationId;

    const newJobId = crypto.randomUUID();
    const ins = await executor.query(
      `INSERT INTO buyer_stock_compensation_jobs (
         id, idempotency_key, compensation_type, source_type, organization_id,
         product_id, quantity, seller_order_id, reservation_id,
         checkout_idempotency_key, reason, status, attempt_count, max_attempts, next_retry_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::numeric, $8, $9, $10, $11, 'PENDING', 0, $12, NOW())
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING *;`,
      [
        newJobId,
        cleanKey,
        input.compensationType,
        input.sourceType,
        orgId,
        input.productId,
        qtyStr,
        input.sellerOrderId || null,
        input.reservationId || null,
        input.checkoutIdempotencyKey || null,
        String(input.reason || 'Stock restoration compensation').slice(0, 500),
        maxAttempts,
      ]
    );

    if (ins.rows.length > 0 && String(ins.rows[0].id) === newJobId) {
      const job = ins.rows[0];
      await this.recordEvent(executor, {
        jobId: String(job.id),
        idempotencyKey: cleanKey,
        eventType: 'INTENT_CREATED',
        attemptNumber: 0,
        details: {
          compensationType: input.compensationType,
          sourceType: input.sourceType,
          organizationId: orgId,
          productId: input.productId,
          quantity: qtyStr,
          sellerOrderId: input.sellerOrderId || null,
          reservationId: input.reservationId || null,
        },
      });
      return { job, created: true };
    }

    const existing = await executor.query(
      `SELECT * FROM buyer_stock_compensation_jobs WHERE idempotency_key = $1 LIMIT 1;`,
      [cleanKey]
    );
    return { job: existing.rows[0], created: false };
  }

  /**
   * Restores DFARM_STORE stock on the caller's open control-plane transaction client.
   * Uses SAVEPOINT rollback on duplicate movement conflict, optimistic locking
   * (`AND version = $3`), exact milli-unit arithmetic, and bounded version retries.
   * NEVER touches any tenant DB.
   */
  public async restoreCentralStoreStockWithClient(
    client: { query: (sql: string, params?: any[]) => Promise<any> },
    params: {
      idempotencyKey: string;
      productId: string;
      quantity: string | number | bigint;
      reason: string;
      actorUserId?: string | null;
      maxVersionRetries?: number;
    }
  ): Promise<{ movementId: string; alreadyApplied: boolean; versionConflicts: number }> {
    const qtyMilli = parsePositiveMilliUnits(params.quantity);
    const qtyStr = fromMilliUnits(qtyMilli);
    const maxRetries = Math.max(1, params.maxVersionRetries ?? DEFAULT_MAX_VERSION_RETRIES);
    let versionConflicts = 0;

    // 1. Check if this exact restoration movement already committed
    const existingMov = await client.query(
      `SELECT id FROM central_store_stock_movements WHERE idempotency_key = $1 LIMIT 1;`,
      [params.idempotencyKey]
    );
    if (existingMov.rows.length > 0) {
      return { movementId: String(existingMov.rows[0].id), alreadyApplied: true, versionConflicts: 0 };
    }

    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
      const cur = await client.query(
        `SELECT version, stock_quantity, location_id
         FROM central_store_products
         WHERE id = $1
         LIMIT 1
         FOR UPDATE;`,
        [params.productId]
      );
      if (cur.rows.length === 0) {
        throw new PermanentCompensationError(
          'PRODUCT_NOT_FOUND',
          'CENTRAL_PRODUCT_NOT_FOUND',
          `Central store product ${params.productId} not found for stock restoration.`
        );
      }
      const ver = Number(cur.rows[0].version);
      const beforeMilli = toMilliUnits(cur.rows[0].stock_quantity);
      const afterMilli = beforeMilli + qtyMilli;
      const beforeStr = fromMilliUnits(beforeMilli);
      const afterStr = fromMilliUnits(afterMilli);
      const locationId = cur.rows[0].location_id;

      const spName = `sp_central_restore_${attempt}`;
      await client.query(`SAVEPOINT ${spName};`);
      try {
        const upd = await client.query(
          `UPDATE central_store_products
           SET stock_quantity = $1::numeric,
               availability_status = CASE WHEN availability_status = 'OUT_OF_STOCK' THEN 'AVAILABLE' ELSE availability_status END,
               version = version + 1,
               updated_at = NOW()
           WHERE id = $2 AND version = $3
           RETURNING id, version, location_id;`,
          [afterStr, params.productId, ver]
        );
        if (upd.rows.length === 0) {
          await client.query(`ROLLBACK TO SAVEPOINT ${spName};`);
          await client.query(`RELEASE SAVEPOINT ${spName};`);
          versionConflicts += 1;
          continue;
        }
        const newVer = Number(upd.rows[0].version);
        const newMovementId = crypto.randomUUID();
        const ins = await client.query(
          `INSERT INTO central_store_stock_movements (
             id, product_id, location_id, movement_type, delta_quantity,
             balance_before, balance_after, previous_version, new_version,
             reason, actor_user_id, idempotency_key
           )
           VALUES ($1, $2, $3, 'STOCK_IN', $4::numeric, $5::numeric, $6::numeric, $7, $8, $9, $10, $11)
           ON CONFLICT (idempotency_key) DO NOTHING
           RETURNING id;`,
          [
            newMovementId,
            params.productId,
            upd.rows[0].location_id ?? locationId,
            qtyStr,
            beforeStr,
            afterStr,
            ver,
            newVer,
            params.reason.slice(0, 500),
            params.actorUserId || null,
            params.idempotencyKey,
          ]
        );
        if (ins.rows.length === 0 || String(ins.rows[0].id) !== newMovementId) {
          // Concurrent duplicate movement won — revert the redundant product UPDATE inside this savepoint!
          await client.query(`ROLLBACK TO SAVEPOINT ${spName};`);
          await client.query(`RELEASE SAVEPOINT ${spName};`);
          const winner = await client.query(
            `SELECT id FROM central_store_stock_movements WHERE idempotency_key = $1 LIMIT 1;`,
            [params.idempotencyKey]
          );
          if (winner.rows.length > 0) {
            return { movementId: String(winner.rows[0].id), alreadyApplied: true, versionConflicts };
          }
          throw new Error(`Central stock movement conflict without winner row for key ${params.idempotencyKey}`);
        }
        await client.query(`RELEASE SAVEPOINT ${spName};`);
        return { movementId: String(ins.rows[0].id), alreadyApplied: false, versionConflicts };
      } catch (err: any) {
        await client.query(`ROLLBACK TO SAVEPOINT ${spName};`).catch(() => {});
        await client.query(`RELEASE SAVEPOINT ${spName};`).catch(() => {});
        if (err?.code === '23505') {
          const winner = await client.query(
            `SELECT id FROM central_store_stock_movements WHERE idempotency_key = $1 LIMIT 1;`,
            [params.idempotencyKey]
          );
          if (winner.rows.length > 0) {
            return { movementId: String(winner.rows[0].id), alreadyApplied: true, versionConflicts };
          }
        }
        throw err;
      }
    }

    throw new StockVersionConflictError(
      `Central store product ${params.productId} exceeded ${maxRetries} optimistic-lock retries during restoration.`
    );
  }

  /**
   * Atomically restores DAIRY_STORE stock inside the strict tenant database transaction.
   * Uses optimistic locking (`AND version = $4`), exact milli-unit arithmetic,
   * unique `(organization_id, idempotency_key)` protection, and bounded version retries.
   * NEVER issues tenant stock SQL against the control-plane DB.
   */
  public async restoreDairyStoreStockAtomic(params: {
    organizationId: string;
    idempotencyKey: string;
    productId: string;
    quantity: string | number | bigint;
    reason: string;
    actorUserId?: string | null;
    maxVersionRetries?: number;
  }): Promise<{ movementId: string; alreadyApplied: boolean; versionConflicts: number }> {
    validateOwnershipScope('DAIRY_STORE', params.organizationId);
    const qtyMilli = parsePositiveMilliUnits(params.quantity);
    const qtyStr = fromMilliUnits(qtyMilli);
    const maxRetries = Math.max(1, params.maxVersionRetries ?? DEFAULT_MAX_VERSION_RETRIES);
    let versionConflicts = 0;

    const tdb = await tenantDbManager.getStrictTenantDb(params.organizationId);

    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
      try {
        return await tdb.withTransaction(async (client: any) => {
          // 1. Pre-check if this exact idempotency key already committed in tenant DB
          const existingMov = await client.query(
            `SELECT id FROM dairy_store_stock_movements
             WHERE organization_id = $1 AND idempotency_key = $2
             LIMIT 1;`,
            [params.organizationId, params.idempotencyKey]
          );
          if (existingMov.rows.length > 0) {
            return {
              movementId: String(existingMov.rows[0].id),
              alreadyApplied: true,
              versionConflicts,
            };
          }

          // 2. Lock product row & read authoritative balance + version
          const cur = await client.query(
            `SELECT version, stock_quantity
             FROM dairy_store_products
             WHERE id = $1 AND organization_id = $2
             LIMIT 1
             FOR UPDATE;`,
            [params.productId, params.organizationId]
          );
          if (cur.rows.length === 0) {
            throw new PermanentCompensationError(
              'PRODUCT_NOT_FOUND',
              'DAIRY_PRODUCT_NOT_FOUND',
              `Dairy store product ${params.productId} not found in org ${params.organizationId} for stock restoration.`
            );
          }

          const ver = Number(cur.rows[0].version);
          const beforeMilli = toMilliUnits(cur.rows[0].stock_quantity);
          const afterMilli = beforeMilli + qtyMilli;
          const beforeStr = fromMilliUnits(beforeMilli);
          const afterStr = fromMilliUnits(afterMilli);

          // 3. Optimistic-lock conditional UPDATE (`AND version = $4`)
          const upd = await client.query(
            `UPDATE dairy_store_products
             SET stock_quantity = $1::numeric,
                 availability_status = CASE WHEN availability_status = 'OUT_OF_STOCK' THEN 'AVAILABLE' ELSE availability_status END,
                 version = version + 1,
                 updated_at = NOW()
             WHERE id = $2 AND organization_id = $3 AND version = $4
             RETURNING id, version;`,
            [afterStr, params.productId, params.organizationId, ver]
          );
          if (upd.rows.length === 0) {
            throw new VersionConflictSentinel(params.productId, ver);
          }
          const newVer = Number(upd.rows[0].version);
          const newMovementId = crypto.randomUUID();

          // 4. Insert idempotent STOCK_IN movement (unique constraint backs up pre-check)
          const ins = await client.query(
            `INSERT INTO dairy_store_stock_movements (
               id, organization_id, product_id, movement_type, delta_quantity,
               balance_before, balance_after, previous_version, new_version,
               reason, actor_user_id, idempotency_key
             )
             VALUES ($1, $2, $3, 'STOCK_IN', $4::numeric, $5::numeric, $6::numeric, $7, $8, $9, $10, $11)
             ON CONFLICT (organization_id, idempotency_key) DO NOTHING
             RETURNING id;`,
            [
              newMovementId,
              params.organizationId,
              params.productId,
              qtyStr,
              beforeStr,
              afterStr,
              ver,
              newVer,
              params.reason.slice(0, 500),
              params.actorUserId || null,
              params.idempotencyKey,
            ]
          );
          if (ins.rows.length === 0 || String(ins.rows[0].id) !== newMovementId) {
            // Throw sentinel so tenant transaction ROLLS BACK the redundant product UPDATE
            throw new DuplicateMovementSentinel(params.idempotencyKey);
          }

          return {
            movementId: String(ins.rows[0].id),
            alreadyApplied: false,
            versionConflicts,
          };
        });
      } catch (err: any) {
        if (err instanceof VersionConflictSentinel) {
          versionConflicts += 1;
          continue;
        }
        if (err instanceof DuplicateMovementSentinel || err?.code === '23505') {
          const winner = await tdb.query(
            `SELECT id FROM dairy_store_stock_movements
             WHERE organization_id = $1 AND idempotency_key = $2
             LIMIT 1;`,
            [params.organizationId, params.idempotencyKey]
          );
          if (winner.rows.length > 0) {
            return {
              movementId: String(winner.rows[0].id),
              alreadyApplied: true,
              versionConflicts,
            };
          }
        }
        throw err;
      }
    }

    throw new StockVersionConflictError(
      `Dairy store product ${params.productId} exceeded ${maxRetries} optimistic-lock retries during restoration.`
    );
  }

  /**
   * Marks a compensation job COMPLETED inside an existing control-plane transaction
   * (used when DFARM_STORE restoration commits atomically alongside reservation release).
   */
  public async markJobCompletedWithClient(
    client: { query: (sql: string, params?: any[]) => Promise<any> },
    params: {
      jobId: string;
      idempotencyKey: string;
      movementId: string;
      alreadyApplied: boolean;
      versionConflicts: number;
      attemptNumber?: number;
    }
  ): Promise<void> {
    const attemptNum = params.attemptNumber ?? 1;
    await client.query(
      `UPDATE buyer_stock_compensation_jobs
       SET status = 'COMPLETED',
           attempt_count = CASE WHEN attempt_count < $2 THEN $2 ELSE attempt_count END,
           completed_at = NOW(),
           completed_movement_id = $3,
           locked_at = NULL,
           locked_by = NULL,
           last_error_class = NULL,
           last_error_code = NULL,
           last_error_message = NULL,
           updated_at = NOW()
       WHERE id = $1;`,
      [params.jobId, attemptNum, params.movementId]
    );
    if (params.versionConflicts > 0) {
      await this.recordEvent(client, {
        jobId: params.jobId,
        idempotencyKey: params.idempotencyKey,
        eventType: 'VERSION_CONFLICT_RETRY',
        attemptNumber: attemptNum,
        details: { versionConflicts: params.versionConflicts },
      });
    }
    await this.recordEvent(client, {
      jobId: params.jobId,
      idempotencyKey: params.idempotencyKey,
      eventType: params.alreadyApplied ? 'RECONCILED_ALREADY_APPLIED' : 'COMPLETED',
      attemptNumber: attemptNum,
      movementId: params.movementId,
      details: { versionConflicts: params.versionConflicts, atomicWithClaim: true },
    });
  }

  /**
   * Claims and executes a single durable compensation job with strict ordering:
   * NEVER marks COMPLETED before the underlying stock restoration transaction commits.
   * NEVER silently swallows errors.
   */
  public async executeCompensationJob(
    jobId: string,
    options?: { ignoreBackoff?: boolean; maxVersionRetries?: number }
  ): Promise<StockCompensationExecutionResult> {
    const ignoreBackoff = options?.ignoreBackoff === true;
    const claimSql = ignoreBackoff
      ? `UPDATE buyer_stock_compensation_jobs
         SET status = 'RETRYING',
             attempt_count = attempt_count + 1,
             locked_at = NOW(),
             locked_by = $2,
             updated_at = NOW()
         WHERE id = $1
           AND status IN ('PENDING', 'RETRYING')
           AND (locked_at IS NULL OR locked_at < NOW() - INTERVAL '${STALE_LOCK_SECONDS} seconds')
         RETURNING *;`
      : `UPDATE buyer_stock_compensation_jobs
         SET status = 'RETRYING',
             attempt_count = attempt_count + 1,
             locked_at = NOW(),
             locked_by = $2,
             updated_at = NOW()
         WHERE id = $1
           AND status IN ('PENDING', 'RETRYING')
           AND (locked_at IS NULL OR locked_at < NOW() - INTERVAL '${STALE_LOCK_SECONDS} seconds')
           AND next_retry_at <= NOW()
         RETURNING *;`;

    const claimRes = await db.query(claimSql, [jobId, this.workerId]);
    if (claimRes.rows.length === 0) {
      const checkRes = await db.query(
        `SELECT id, idempotency_key, status, completed_movement_id
         FROM buyer_stock_compensation_jobs WHERE id = $1 LIMIT 1;`,
        [jobId]
      );
      if (checkRes.rows.length === 0) {
        return {
          jobId,
          idempotencyKey: '',
          status: 'NOT_FOUND',
          executed: false,
          alreadyApplied: false,
          movementId: null,
          versionConflicts: 0,
        };
      }
      const existing = checkRes.rows[0];
      return {
        jobId,
        idempotencyKey: String(existing.idempotency_key),
        status:
          existing.status === 'COMPLETED'
            ? 'COMPLETED'
            : existing.status === 'PERMANENT_FAILURE'
              ? 'PERMANENT_FAILURE'
              : 'LOCKED_BY_OTHER',
        executed: false,
        alreadyApplied: existing.status === 'COMPLETED',
        movementId: existing.completed_movement_id ? String(existing.completed_movement_id) : null,
        versionConflicts: 0,
      };
    }

    const job = claimRes.rows[0];
    const idempotencyKey = String(job.idempotency_key);
    const attemptCount = Number(job.attempt_count);
    const maxAttempts = Number(job.max_attempts);
    const sourceType = job.source_type as StockCompensationSourceType;
    const organizationId = job.organization_id ? String(job.organization_id) : null;

    await this.recordEvent(db, {
      jobId,
      idempotencyKey,
      eventType: 'ATTEMPT_STARTED',
      attemptNumber: attemptCount,
      details: { workerId: this.workerId, sourceType, organizationId },
    });

    try {
      validateOwnershipScope(sourceType, organizationId);

      let outcome: { movementId: string; alreadyApplied: boolean; versionConflicts: number };
      if (sourceType === 'DFARM_STORE') {
        outcome = await db.withTransaction(async (client: any) =>
          this.restoreCentralStoreStockWithClient(client, {
            idempotencyKey,
            productId: String(job.product_id),
            quantity: String(job.quantity),
            reason: String(job.reason),
            maxVersionRetries: options?.maxVersionRetries,
          })
        );
      } else {
        outcome = await this.restoreDairyStoreStockAtomic({
          organizationId: organizationId!,
          idempotencyKey,
          productId: String(job.product_id),
          quantity: String(job.quantity),
          reason: String(job.reason),
          maxVersionRetries: options?.maxVersionRetries,
        });
      }

      if (outcome.versionConflicts > 0) {
        await this.recordEvent(db, {
          jobId,
          idempotencyKey,
          eventType: 'VERSION_CONFLICT_RETRY',
          attemptNumber: attemptCount,
          details: { versionConflicts: outcome.versionConflicts },
        });
      }

      // Mark COMPLETED strictly AFTER the restoration transaction has durably committed
      await db.query(
        `UPDATE buyer_stock_compensation_jobs
         SET status = 'COMPLETED',
             completed_at = NOW(),
             completed_movement_id = $2,
             locked_at = NULL,
             locked_by = NULL,
             last_error_class = NULL,
             last_error_code = NULL,
             last_error_message = NULL,
             updated_at = NOW()
         WHERE id = $1;`,
        [jobId, outcome.movementId]
      );
      await this.recordEvent(db, {
        jobId,
        idempotencyKey,
        eventType: outcome.alreadyApplied ? 'RECONCILED_ALREADY_APPLIED' : 'COMPLETED',
        attemptNumber: attemptCount,
        movementId: outcome.movementId,
        details: { versionConflicts: outcome.versionConflicts },
      });

      return {
        jobId,
        idempotencyKey,
        status: 'COMPLETED',
        executed: true,
        alreadyApplied: outcome.alreadyApplied,
        movementId: outcome.movementId,
        versionConflicts: outcome.versionConflicts,
      };
    } catch (err: any) {
      const classified = classifyCompensationError(err);
      const exhausted = !classified.retryable || attemptCount >= maxAttempts;
      const nextStatus: StockCompensationStatus = exhausted ? 'PERMANENT_FAILURE' : 'PENDING';
      const backoffMs = computeBackoffMs(classified.errorClass, attemptCount);
      const nextRetryIso = new Date(Date.now() + backoffMs).toISOString();

      logger.error(
        {
          jobId,
          idempotencyKey,
          sourceType,
          organizationId,
          productId: job.product_id,
          quantity: String(job.quantity),
          attemptCount,
          maxAttempts,
          nextStatus,
          nextRetryAt: exhausted ? null : nextRetryIso,
          errorClass: classified.errorClass,
          errorCode: classified.errorCode,
          errorMessage: classified.errorMessage,
        },
        exhausted
          ? 'Buyer stock compensation entered PERMANENT_FAILURE — manual intervention required'
          : 'Buyer stock compensation failed; durable retry scheduled'
      );

      await db.query(
        `UPDATE buyer_stock_compensation_jobs
         SET status = $2,
             next_retry_at = $3::timestamptz,
             locked_at = NULL,
             locked_by = NULL,
             last_error_class = $4,
             last_error_code = $5,
             last_error_message = $6,
             updated_at = NOW()
         WHERE id = $1;`,
        [
          jobId,
          nextStatus,
          nextRetryIso,
          classified.errorClass,
          classified.errorCode,
          classified.errorMessage,
        ]
      );

      await this.recordEvent(db, {
        jobId,
        idempotencyKey,
        eventType: exhausted ? 'PERMANENT_FAILURE' : 'RETRY_SCHEDULED',
        attemptNumber: attemptCount,
        errorClass: classified.errorClass,
        errorCode: classified.errorCode,
        errorMessage: classified.errorMessage,
        details: { backoffMs: exhausted ? 0 : backoffMs, nextRetryAt: exhausted ? null : nextRetryIso },
      });

      if (exhausted) {
        await buyerNotificationService.emit({
          dedupeKey: `stock-comp-perm-fail:${jobId}`,
          recipientType: 'PLATFORM_ADMIN',
          recipientOrgId: null,
          eventType: 'STOCK_COMPENSATION_PERMANENT_FAILURE',
          title: 'Stock compensation requires action',
          message: `Failed to restore ${job.quantity} unit(s) for ${sourceType} product ${job.product_id} (${classified.errorClass}).`,
          payload: { jobId, idempotencyKey, sourceType, organizationId, productId: job.product_id, errorClass: classified.errorClass },
        });
        if (sourceType === 'DAIRY_STORE' && organizationId) {
          await buyerNotificationService.emit({
            dedupeKey: `stock-comp-perm-fail-dairy:${jobId}`,
            recipientType: 'DAIRY_ADMIN',
            recipientOrgId: organizationId,
            eventType: 'STOCK_COMPENSATION_PERMANENT_FAILURE',
            title: 'Store stock restoration failed',
            message: `Restoration of ${job.quantity} unit(s) for product ${job.product_id} failed permanently (${classified.errorClass}).`,
            payload: { jobId, idempotencyKey, productId: job.product_id, errorClass: classified.errorClass },
          });
        }
      }

      return {
        jobId,
        idempotencyKey,
        status: nextStatus,
        executed: true,
        alreadyApplied: false,
        movementId: null,
        versionConflicts: 0,
        errorClass: classified.errorClass,
        errorCode: classified.errorCode,
        errorMessage: classified.errorMessage,
      };
    }
  }

  /**
   * Controlled recovery sweep for PENDING and stale-locked RETRYING compensation jobs.
   */
  public async reconcilePendingJobs(options?: {
    limit?: number;
    ignoreBackoff?: boolean;
    organizationId?: string;
    maxVersionRetries?: number;
  }): Promise<{
    attempted: number;
    completed: number;
    reconciledAlreadyApplied: number;
    pendingRetry: number;
    permanentFailure: number;
    skippedLocked: number;
  }> {
    const limit = Math.max(1, Math.min(200, Number(options?.limit ?? 50)));
    const args: any[] = [];
    const conditions: string[] = [
      `status IN ('PENDING', 'RETRYING')`,
      `(locked_at IS NULL OR locked_at < NOW() - INTERVAL '${STALE_LOCK_SECONDS} seconds')`,
    ];
    if (!options?.ignoreBackoff) {
      conditions.push(`next_retry_at <= NOW()`);
    }
    if (options?.organizationId) {
      args.push(options.organizationId);
      conditions.push(`organization_id = $${args.length}`);
    }
    args.push(limit);

    const res = await db.query(
      `SELECT id
       FROM buyer_stock_compensation_jobs
       WHERE ${conditions.join(' AND ')}
       ORDER BY next_retry_at ASC, created_at ASC
       LIMIT $${args.length};`,
      args
    );

    const summary = {
      attempted: res.rows.length,
      completed: 0,
      reconciledAlreadyApplied: 0,
      pendingRetry: 0,
      permanentFailure: 0,
      skippedLocked: 0,
    };

    for (const row of res.rows) {
      const outcome = await this.executeCompensationJob(String(row.id), {
        ignoreBackoff: options?.ignoreBackoff,
        maxVersionRetries: options?.maxVersionRetries,
      });
      if (!outcome.executed) {
        if (outcome.status === 'COMPLETED') {
          summary.reconciledAlreadyApplied += 1;
        } else {
          summary.skippedLocked += 1;
        }
        continue;
      }
      if (outcome.status === 'COMPLETED') {
        if (outcome.alreadyApplied) {
          summary.reconciledAlreadyApplied += 1;
        } else {
          summary.completed += 1;
        }
      } else if (outcome.status === 'PERMANENT_FAILURE') {
        summary.permanentFailure += 1;
      } else {
        summary.pendingRetry += 1;
      }
    }

    return summary;
  }

  public async getSummary(organizationId?: string | null): Promise<StockCompensationSummary> {
    const args: any[] = [];
    const where = organizationId ? `WHERE organization_id = $1` : '';
    if (organizationId) args.push(organizationId);
    const res = await db.query(
      `SELECT status, COUNT(*)::int AS cnt
       FROM buyer_stock_compensation_jobs
       ${where}
       GROUP BY status;`,
      args
    );
    const summary: StockCompensationSummary = {
      pending: 0,
      retrying: 0,
      permanentFailure: 0,
      completed: 0,
      unresolved: 0,
    };
    for (const row of res.rows) {
      const c = Number(row.cnt || 0);
      if (row.status === 'PENDING') summary.pending += c;
      else if (row.status === 'RETRYING') summary.retrying += c;
      else if (row.status === 'PERMANENT_FAILURE') summary.permanentFailure += c;
      else if (row.status === 'COMPLETED') summary.completed += c;
    }
    summary.unresolved = summary.pending + summary.retrying + summary.permanentFailure;
    return summary;
  }

  public async listCompensationJobs(params?: {
    organizationId?: string | null;
    status?: string;
    unresolvedOnly?: boolean;
    limit?: number;
  }) {
    const args: any[] = [];
    const conditions: string[] = [];
    if (params?.organizationId) {
      args.push(params.organizationId);
      conditions.push(`organization_id = $${args.length}`);
    }
    if (params?.unresolvedOnly) {
      conditions.push(`status IN ('PENDING', 'RETRYING', 'PERMANENT_FAILURE')`);
    } else if (params?.status && params.status !== 'ALL') {
      args.push(String(params.status).toUpperCase());
      conditions.push(`status = $${args.length}`);
    }
    const limit = Math.max(1, Math.min(200, Number(params?.limit ?? 100)));
    args.push(limit);

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await db.query(
      `SELECT * FROM buyer_stock_compensation_jobs
       ${where}
       ORDER BY created_at DESC
       LIMIT $${args.length};`,
      args
    );
    const summary = await this.getSummary(params?.organizationId ?? null);

    const jobs = [];
    for (const r of res.rows) {
      const evtRes = await db.query(
        `SELECT id, event_type, attempt_number, error_class, error_code, error_message, movement_id, details_json, created_at
         FROM buyer_stock_compensation_events
         WHERE job_id = $1
         ORDER BY created_at ASC;`,
        [r.id]
      );
      jobs.push({
        id: r.id,
        idempotencyKey: r.idempotency_key,
        compensationType: r.compensation_type,
        sourceType: r.source_type,
        organizationId: r.organization_id ?? null,
        productId: r.product_id,
        quantity: fromMilliUnits(toMilliUnits(r.quantity)),
        sellerOrderId: r.seller_order_id ?? null,
        reservationId: r.reservation_id ?? null,
        checkoutIdempotencyKey: r.checkout_idempotency_key ?? null,
        reason: r.reason,
        status: r.status as StockCompensationStatus,
        attemptCount: Number(r.attempt_count),
        maxAttempts: Number(r.max_attempts),
        nextRetryAt: r.next_retry_at ? new Date(r.next_retry_at).toISOString() : null,
        lockedAt: r.locked_at ? new Date(r.locked_at).toISOString() : null,
        lockedBy: r.locked_by ?? null,
        lastErrorClass: r.last_error_class ?? null,
        lastErrorCode: r.last_error_code ?? null,
        lastErrorMessage: r.last_error_message ?? null,
        completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
        completedMovementId: r.completed_movement_id ?? null,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
        events: evtRes.rows.map((e: any) => ({
          id: e.id,
          eventType: e.event_type,
          attemptNumber: Number(e.attempt_number),
          errorClass: e.error_class ?? null,
          errorCode: e.error_code ?? null,
          errorMessage: e.error_message ?? null,
          movementId: e.movement_id ?? null,
          details: e.details_json || {},
          createdAt: e.created_at ? new Date(e.created_at).toISOString() : null,
        })),
      });
    }

    return { summary, jobs };
  }
}

export const buyerStockCompensationService = new BuyerStockCompensationService();
