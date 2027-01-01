import pg from 'pg';
/**
 * Registers PostgreSQL SQL functions omitted by pg-mem so offline test doubles
 * stay behaviorally aligned with PostgreSQL 17 queries.
 */
export declare function registerPgMemSqlFunctions(db: any): void;
export declare class PostgresDatabase {
    private static instance;
    readonly pool: pg.Pool;
    private memDbInstance;
    private memDbAdapter;
    private memDbMutexTail;
    private isPostgresConnected;
    private closePromise;
    private acquireMemDbMutex;
    private constructor();
    private logCentralTargetDiagnostics;
    static getInstance(): PostgresDatabase;
    private withTimeout;
    checkConnection(): Promise<boolean>;
    getHealth(): {
        status: 'CONNECTED' | 'DISCONNECTED';
        databaseMode: 'PHYSICAL_POSTGRES' | 'TEST_ISOLATED_MEM_DB';
        poolSize: number;
        idleCount: number;
        waitingCount: number;
    };
    private isRealPostgresRequired;
    private isTestEnvironment;
    private isInMemoryFallbackAllowed;
    /**
     * Explicit In-Memory Test Double: Allowed in unit tests and development fallback
     * when physical PostgreSQL cluster is unreachable.
     * STRICTLY prohibited in production server runtime and when REQUIRE_REAL_POSTGRES=1.
     */
    private getOrCreateTestMemDb;
    private normalizePgMemSql;
    private executePgMemSavepointSql;
    private wrapPgMemPool;
    query<T extends pg.QueryResultRow = any>(text: string, params?: any[]): Promise<pg.QueryResult<T>>;
    getClient(): Promise<any>;
    withTransaction<T>(callback: (client: pg.PoolClient) => Promise<T>): Promise<T>;
    private waitForExternalPoolShutdown;
    close(): Promise<void>;
}
export declare const db: PostgresDatabase;
//# sourceMappingURL=PostgresPool.d.ts.map