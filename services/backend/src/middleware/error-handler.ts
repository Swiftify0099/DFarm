import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../shared/errors/app-error.js';
import { ApiResponse } from '../shared/response/api-response.js';
import { logger } from '../shared/logger/index.js';
import { sanitizePostgresLogMessage } from '../shared/errors/postgres-error.js';

interface PostgrestErrorLike {
  code?: string;
  message?: string;
  details?: string;
  detail?: string;
  hint?: string;
  table?: string;
  column?: string;
  constraint?: string;
}

export function errorHandler(
  err: Error | AppError | ZodError | PostgrestErrorLike,
  req: Request,
  res: Response,
  _next: NextFunction
): Response | void {
  if (res.headersSent) {
    return _next(err);
  }

  // 0. Body-parser payload size & JSON parse errors
  if ((err as any)?.type === 'entity.too.large' || (err as any)?.status === 413 || (err as any)?.statusCode === 413) {
    logger.warn({ reqId: req.id, url: req.originalUrl, message: err.message }, 'Request payload exceeded body limit');
    return ApiResponse.error(
      res,
      'DOCUMENT_TOO_LARGE',
      'Uploaded payload exceeds the maximum server limit. Crop or compress the image/PDF and retry.',
      413
    );
  }
  if (err instanceof SyntaxError && 'status' in err && (err as any).status === 400) {
    logger.warn({ reqId: req.id, url: req.originalUrl, message: err.message }, 'Malformed JSON in request body');
    return ApiResponse.error(res, 'BAD_REQUEST', 'Malformed JSON in request body', 400);
  }

  // 1. Zod Validation Errors
  if (err instanceof ZodError || (err as any)?.name === 'ZodError') {
    const issues = (err as any).issues || [];
    const formattedErrors = issues.map((e: any) => ({
      field: (e.path as any[])?.join('.') || '',
      message: e.message,
      rule: e.code || 'INVALID',
    }));
    logger.warn({ reqId: req.id, url: req.originalUrl, errors: formattedErrors }, 'Validation error');
    return ApiResponse.error(res, 'VALIDATION_ERROR', 'Request validation failed', 400, formattedErrors);
  }

  // 2. Custom Application Operational Errors
  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error({ reqId: req.id, url: req.originalUrl, err }, err.message);
    } else {
      logger.warn({ reqId: req.id, url: req.originalUrl, code: err.code }, err.message);
    }
    return ApiResponse.error(res, err.code, err.message, err.statusCode, err.details);
  }

  // 3. PostgreSQL / PostgREST Error Codes
  const pgErr = err as PostgrestErrorLike;
  if (pgErr.code) {
    // Unique constraint violation (e.g. mobile duplicate, AMC plan name duplicate)
    if (pgErr.code === '23505') {
      logger.warn({ reqId: req.id, code: pgErr.code, message: pgErr.message }, 'Database unique constraint violation');
      const msg = pgErr.message || '';
      const lowerMsg = msg.toLowerCase();
      const isAmcPlanName =
        lowerMsg.includes('amc_plans_name_key') ||
        (lowerMsg.includes('amc_plans') && lowerMsg.includes('name'));
      if (isAmcPlanName) {
        return ApiResponse.error(
          res,
          'AMC_PLAN_NAME_EXISTS',
          'An AMC plan with this name already exists. Choose another name or inspect the existing plan.',
          409
        );
      }
      const isMobile = lowerMsg.includes('mobile') || msg.includes('normalized_mobile_number') || msg.includes('uq_customer_mobile_per_org');
      const errCode = isMobile ? 'DUPLICATE_MOBILE_NUMBER' : 'DUPLICATE_RECORD';
      const errMsg = isMobile
        ? 'Customer with this mobile number already exists in this organization'
        : 'A record with these unique details already exists in the system';
      return ApiResponse.error(res, errCode, errMsg, 409);
    }

    // Foreign key violation
    if (pgErr.code === '23503') {
      logger.warn({ reqId: req.id, code: pgErr.code, message: pgErr.message }, 'Database foreign key violation');
      return ApiResponse.error(
        res,
        'FOREIGN_KEY_VIOLATION',
        'Referenced entity or relationship does not exist',
        400
      );
    }

    // Custom RPC P0002 (Not found)
    if (pgErr.code === 'P0002') {
      logger.warn({ reqId: req.id, code: pgErr.code, message: pgErr.message }, 'Entity not found in database RPC');
      return ApiResponse.error(res, 'NOT_FOUND', pgErr.message || 'Requested resource was not found', 404);
    }

    // Permission / Authorization violation
    if (pgErr.code === '42501') {
      logger.warn({ reqId: req.id, code: pgErr.code, message: pgErr.message }, 'Database authorization violation');
      return ApiResponse.error(res, 'FORBIDDEN', pgErr.message || 'Permission denied', 403);
    }

    // Schema / migration mismatch (e.g., unapplied additive migration column or table)
    // Return 503 with non-leaking code so clients do not mistake a deterministic rollback for a lost-response 500 timeout loop.
    if (pgErr.code === '42703' || pgErr.code === '42P01') {
      logger.error(
        { reqId: req.id, url: req.originalUrl, code: pgErr.code, message: pgErr.message },
        'Database schema mismatch detected (pending migration likely required)'
      );
      return ApiResponse.error(
        res,
        'SCHEMA_MIGRATION_REQUIRED',
        'Service is temporarily unavailable while a database update is pending. Please try again shortly.',
        503
      );
    }

    // Check constraint, business rule, or data exception
    if (
      pgErr.code === '23514' ||
      pgErr.code === '22023' ||
      pgErr.code === '22000' ||
      pgErr.code === '22001' ||
      pgErr.code === '22003' ||
      pgErr.code === '22P02' ||
      pgErr.code === 'P0001'
    ) {
      logger.warn({ reqId: req.id, code: pgErr.code, message: pgErr.message }, 'Database check constraint or business rule violation');
      return ApiResponse.error(
        res,
        'INVALID_DATA_CONSTRAINT',
        pgErr.message || 'Data violates business validation constraints',
        400
      );
    }
  }

  // 4. Unhandled / Unexpected Server Errors (never leak internal trace or secrets)
  logger.error(
    {
      reqId: req.id,
      url: req.originalUrl,
      errName: (err as any)?.name,
      pgCode: pgErr.code,
      table: pgErr.table,
      column: pgErr.column,
      constraint: pgErr.constraint,
      errMessage: sanitizePostgresLogMessage(err?.message),
      errDetail: pgErr.detail ? sanitizePostgresLogMessage(pgErr.detail) : undefined,
      err,
    },
    'Unhandled server exception'
  );
  return ApiResponse.error(
    res,
    'INTERNAL_SERVER_ERROR',
    'An unexpected server error occurred. Please contact system support.',
    500
  );
}
