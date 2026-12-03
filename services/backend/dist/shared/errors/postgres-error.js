export function isPostgresConnectionError(err) {
    if (!err)
        return false;
    const code = String(err.code || '');
    const msg = String(err.message || '');
    if (code === 'ECONNREFUSED' ||
        code === 'ENOTFOUND' ||
        code === 'ENETUNREACH' ||
        code === 'EAI_AGAIN' ||
        code === 'ETIMEDOUT' ||
        code === 'ECONNABORTED' ||
        code === '28P01' ||
        code === '28000' ||
        code === '3D000' ||
        code === '08001' ||
        code === '08006' ||
        code === 'ECONNRESET' ||
        code === '57P01' ||
        code === '57P02' ||
        code === '57P03') {
        return true;
    }
    if (code === 'XX000' && /tenant or user not found|connection|pool|timeout/i.test(msg)) {
        return true;
    }
    return /Connection terminated|timeout|timed out|socket hang up|connection is currently unavailable|Physical PostgreSQL connection failed/i.test(msg);
}
export function isMissingSchemaError(err) {
    if (!err)
        return false;
    const code = String(err.code || '');
    const msg = `${err.name || ''} ${err.message || ''}`;
    return (code === '42P01' ||
        code === '42703' ||
        /does not exist|ColumnNotFound|RelationNotFound|Column\s+"[^"]+"\s+not found|Relation\s+"[^"]+"\s+does not exist/i.test(msg));
}
export function classifyPostgresError(err, operation) {
    const anyErr = err;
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
        return {
            category: 'MISSING_COLUMN',
            pgCode: pgCode || '42703',
            pgErrorName,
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
//# sourceMappingURL=postgres-error.js.map