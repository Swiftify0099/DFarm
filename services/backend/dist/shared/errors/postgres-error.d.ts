export type PostgresErrorCategory = 'CONNECTION_REFUSED' | 'HOST_NOT_FOUND' | 'AUTHENTICATION_FAILED' | 'DATABASE_NOT_FOUND' | 'MISSING_TABLE' | 'MISSING_COLUMN' | 'PERMISSION_DENIED' | 'CONNECTION_TIMEOUT' | 'POOL_UNAVAILABLE' | 'UNKNOWN_DATABASE_ERROR';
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
export declare function sanitizePostgresLogMessage(message: unknown): string;
export declare function extractMissingColumnDiagnostics(err: unknown): MissingColumnDiagnostics;
export declare function isPostgresConnectionError(err: any): boolean;
export declare function isMissingSchemaError(err: any): boolean;
export declare function classifyPostgresError(err: unknown, operation: string): ClassifiedPostgresError;
//# sourceMappingURL=postgres-error.d.ts.map