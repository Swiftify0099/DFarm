export type PostgresErrorCategory =
  | 'CONNECTION_REFUSED'
  | 'HOST_NOT_FOUND'
  | 'AUTHENTICATION_FAILED'
  | 'DATABASE_NOT_FOUND'
  | 'MISSING_TABLE'
  | 'MISSING_COLUMN'
  | 'PERMISSION_DENIED'
  | 'CONNECTION_TIMEOUT'
  | 'POOL_UNAVAILABLE'
  | 'UNKNOWN_DATABASE_ERROR';

export interface ClassifiedPostgresError {
  category: PostgresErrorCategory;
  pgCode?: string;
  pgErrorName?: string;
  missingColumn?: string;
  tableName?: string;
  expectedMigrations?: string[];
  detail?: string;
  hint?: string;
  isConnectionError: boolean;
  isSchemaError: boolean;
  isPermissionError: boolean;
  userMessage: string;
}

export interface MissingColumnDiagnostics {
  missingColumn?: string;
  tableName?: string;
  expectedMigrations?: string[];
}

const SAFE_SQL_IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const KNOWN_COLUMN_MIGRATIONS: Readonly<
  Record<string, { table?: string; migrations: readonly string[] }>
> = {
  timezone: { table: 'organizations', migrations: ['053'] },
  morning_shift_start_hour: { table: 'organizations', migrations: ['058'] },
  morning_shift_end_hour: { table: 'organizations', migrations: ['058'] },
  pricing_axes_mode: { table: 'dairy_measurement_configs', migrations: ['058'] },
  axes_mode: { table: 'rate_charts', migrations: ['059'] },
  degree_min: { table: 'rate_chart_versions', migrations: ['059'] },
  degree_max: { table: 'rate_chart_versions', migrations: ['059'] },
  degree_percentage: { table: 'rate_chart_cells', migrations: ['059'] },
  ocr_source_metadata: { table: 'rate_chart_versions', migrations: ['059'] },
  measurement_config_id: { table: 'milk_collections', migrations: ['059'] },
  measurement_config_version: { table: 'milk_collections', migrations: ['059'] },
  pricing_rule: { table: 'milk_collections', migrations: ['059'] },
  applied_rate_snapshot: { table: 'milk_collections', migrations: ['059'] },
  file_content: { table: 'bank_submissions', migrations: ['059'] },
  linked_bill_id: { table: 'customer_payouts', migrations: ['059'] },
  payment_status: { table: 'monthly_bills', migrations: ['059'] },
  amount_paid: { table: 'monthly_bills', migrations: ['059'] },
  remaining_payable: { table: 'monthly_bills', migrations: ['059'] },
  last_payment_reference: { table: 'monthly_bills', migrations: ['059'] },
  counter_name: { table: 'users', migrations: ['053'] },
  latitude: { table: 'organizations', migrations: ['028'] },
  longitude: { table: 'organizations', migrations: ['028'] },
  formatted_address: { table: 'organizations', migrations: ['028'] },
  place_id: { table: 'organizations', migrations: ['028'] },
  primary_admin_activated: { table: 'organizations', migrations: ['029'] },
  activated_at: { migrations: ['029'] },
};

export function sanitizePostgresLogMessage(message: unknown): string {
  const raw = message instanceof Error ? message.message : String(message || '');
  return raw.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]');
}

export function extractMissingColumnDiagnostics(err: unknown): MissingColumnDiagnostics {
  if (!err || typeof err !== 'object') {
    return {};
  }
  const anyErr = err as Record<string, unknown>;
  const msg = `${typeof anyErr['name'] === 'string' ? anyErr['name'] : ''} ${
    typeof anyErr['message'] === 'string' ? anyErr['message'] : ''
  }`;

  let missingColumn: string | undefined;
  let tableName: string | undefined;
  let aliasOrTable: string | undefined;

  const explicitRelationMatch =
    /column\s+"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s+of\s+relation\s+"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s+does\s+not\s+exist/i.exec(
      msg
    );
  if (explicitRelationMatch) {
    missingColumn = explicitRelationMatch[1];
    tableName = explicitRelationMatch[2];
  } else {
    const qualifiedMatch =
      /column\s+"?(?:([a-zA-Z_][a-zA-Z0-9_]*)\.)?([a-zA-Z_][a-zA-Z0-9_]*)"?\s+(?:does\s+not\s+exist|not\s+found)/i.exec(
        msg
      );
    if (qualifiedMatch) {
      aliasOrTable = qualifiedMatch[1];
      missingColumn = qualifiedMatch[2];
    }
  }

  if (missingColumn && !SAFE_SQL_IDENTIFIER_RE.test(missingColumn)) {
    missingColumn = undefined;
  }

  if (!tableName && typeof anyErr['table'] === 'string' && SAFE_SQL_IDENTIFIER_RE.test(anyErr['table'])) {
    tableName = anyErr['table'];
  }

  const normalizedColumn = missingColumn?.toLowerCase();
  const known = normalizedColumn ? KNOWN_COLUMN_MIGRATIONS[normalizedColumn] : undefined;

  if (!tableName) {
    if (aliasOrTable && SAFE_SQL_IDENTIFIER_RE.test(aliasOrTable) && aliasOrTable.length > 2) {
      tableName = aliasOrTable;
    } else if (known?.table) {
      tableName = known.table;
    }
  }

  const expectedMigrations = known ? [...known.migrations] : undefined;

  return {
    ...(missingColumn ? { missingColumn } : {}),
    ...(tableName ? { tableName } : {}),
    ...(expectedMigrations && expectedMigrations.length > 0 ? { expectedMigrations } : {}),
  };
}

export function isPostgresConnectionError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '');

  if (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'ENETUNREACH' ||
    code === 'EAI_AGAIN' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNABORTED' ||
    code === '28P01' ||
    code === '28000' ||
    code === '3D000' ||
    code === '08000' ||
    code === '08001' ||
    code === '08003' ||
    code === '08004' ||
    code === '08006' ||
    code === '08007' ||
    code === 'ECONNRESET' ||
    code === '57P01' ||
    code === '57P02' ||
    code === '57P03'
  ) {
    return true;
  }

  if (code === 'XX000' && /tenant or user not found|connection|pool|timeout/i.test(msg)) {
    return true;
  }

  return /Connection terminated|timeout|timed out|socket hang up|connection is currently unavailable|Physical PostgreSQL connection failed/i.test(
    msg
  );
}

export function isMissingSchemaError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = `${err.name || ''} ${err.message || ''}`;
  return (
    code === '42P01' ||
    code === '42703' ||
    /does not exist|ColumnNotFound|RelationNotFound|Column\s+"[^"]+"\s+not found|Relation\s+"[^"]+"\s+does not exist/i.test(msg)
  );
}

export function classifyPostgresError(err: unknown, operation: string): ClassifiedPostgresError {
  const anyErr = err as any;
  const pgCode = anyErr?.code ? String(anyErr.code) : undefined;
  const pgErrorName = anyErr?.name ? String(anyErr.name) : undefined;
  const msg = err instanceof Error ? err.message : String(err || '');
  const detail = anyErr?.detail ? String(anyErr.detail) : undefined;
  const hint = anyErr?.hint ? String(anyErr.hint) : undefined;

  if (pgCode === 'ECONNREFUSED') {
    return {
      category: 'CONNECTION_REFUSED',
      pgCode,
      pgErrorName,
      detail,
      hint,
      isConnectionError: true,
      isSchemaError: false,
      isPermissionError: false,
      userMessage: `Central database connection refused during ${operation}. Verify DATABASE_URL / CENTRAL_DATABASE_URL host and port.`,
    };
  }

  if (pgCode === 'ENOTFOUND' || pgCode === 'EAI_AGAIN' || pgCode === 'ENETUNREACH') {
    return {
      category: 'HOST_NOT_FOUND',
      pgCode,
      pgErrorName,
      detail,
      hint,
      isConnectionError: true,
      isSchemaError: false,
      isPermissionError: false,
      userMessage: `Central database host unreachable during ${operation} (${pgCode}). Verify Supabase pooler hostname and network routing.`,
    };
  }

  if (pgCode === '28P01' || pgCode === '28000' || (pgCode === 'XX000' && /tenant or user not found|password/i.test(msg))) {
    return {
      category: 'AUTHENTICATION_FAILED',
      pgCode,
      pgErrorName,
      detail,
      hint,
      isConnectionError: true,
      isSchemaError: false,
      isPermissionError: false,
      userMessage: `Central database authentication failed during ${operation} (${pgCode}). Verify database credentials and pooler user format.`,
    };
  }

  if (pgCode === '3D000') {
    return {
      category: 'DATABASE_NOT_FOUND',
      pgCode,
      pgErrorName,
      detail,
      hint,
      isConnectionError: true,
      isSchemaError: false,
      isPermissionError: false,
      userMessage: `Target central database does not exist during ${operation} (3D000). Verify database name in CENTRAL_DATABASE_URL / DATABASE_URL.`,
    };
  }

  if (pgCode === '42P01' || /RelationNotFound|relation .* does not exist/i.test(`${pgErrorName || ''} ${msg}`)) {
    return {
      category: 'MISSING_TABLE',
      pgCode: pgCode || '42P01',
      pgErrorName,
      detail,
      hint,
      isConnectionError: false,
      isSchemaError: true,
      isPermissionError: false,
      userMessage: `Central database table missing during ${operation} (${pgCode || '42P01'}). Apply pending control-plane migrations.`,
    };
  }

  if (pgCode === '42703' || /ColumnNotFound|column .* does not exist/i.test(`${pgErrorName || ''} ${msg}`)) {
    const colDiag = extractMissingColumnDiagnostics(err);
    return {
      category: 'MISSING_COLUMN',
      pgCode: pgCode || '42703',
      pgErrorName,
      ...(colDiag.missingColumn ? { missingColumn: colDiag.missingColumn } : {}),
      ...(colDiag.tableName ? { tableName: colDiag.tableName } : {}),
      ...(colDiag.expectedMigrations ? { expectedMigrations: colDiag.expectedMigrations } : {}),
      detail,
      hint,
      isConnectionError: false,
      isSchemaError: true,
      isPermissionError: false,
      userMessage: `Central database schema mismatch during ${operation} (${pgCode || '42703'}). Apply pending control-plane migrations.`,
    };
  }

  if (pgCode === '42501') {
    return {
      category: 'PERMISSION_DENIED',
      pgCode,
      pgErrorName,
      detail,
      hint,
      isConnectionError: false,
      isSchemaError: false,
      isPermissionError: true,
      userMessage: `Database permission or RLS policy denied access during ${operation} (42501).`,
    };
  }

  if (pgCode === 'ETIMEDOUT' || pgCode === 'ECONNABORTED' || /timeout|timed out/i.test(msg)) {
    return {
      category: 'CONNECTION_TIMEOUT',
      pgCode,
      pgErrorName,
      detail,
      hint,
      isConnectionError: true,
      isSchemaError: false,
      isPermissionError: false,
      userMessage: `Central database request timed out during ${operation}. Check pooler connectivity and database health.`,
    };
  }

  if (isPostgresConnectionError(anyErr)) {
    return {
      category: 'POOL_UNAVAILABLE',
      pgCode,
      pgErrorName,
      detail,
      hint,
      isConnectionError: true,
      isSchemaError: false,
      isPermissionError: false,
      userMessage: `Central database connection unavailable during ${operation}${pgCode ? ` (${pgCode})` : ''}.`,
    };
  }

  return {
    category: 'UNKNOWN_DATABASE_ERROR',
    pgCode,
    pgErrorName,
    detail,
    hint,
    isConnectionError: false,
    isSchemaError: false,
    isPermissionError: false,
    userMessage: `Service temporarily unavailable during ${operation}${pgCode ? ` (${pgCode})` : ''}. Please check backend logs and retry.`,
  };
}
