import * as SQLite from 'expo-sqlite';
import { OFFLINE_SQLITE_DB_NAME } from '../security';
import {
  BaseSqliteStorageAdapter,
  type SqlBindParam,
  type SqliteDriver,
  type SqliteExecutionContext,
} from './BaseSqliteStorageAdapter';

function wrapExpoSqliteExecutor(
  executor: Pick<SQLite.SQLiteDatabase, 'execAsync' | 'runAsync' | 'getFirstAsync' | 'getAllAsync'>
): SqliteExecutionContext {
  return {
    async exec(sql: string): Promise<void> {
      await executor.execAsync(sql);
    },
    async run(sql: string, params: SqlBindParam[] = []): Promise<{ changes: number }> {
      const res = await executor.runAsync(sql, params);
      return { changes: res.changes };
    },
    async getFirst<T extends Record<string, unknown>>(
      sql: string,
      params: SqlBindParam[] = []
    ): Promise<T | null> {
      const row = await executor.getFirstAsync<T>(sql, params);
      return row ?? null;
    },
    async getAll<T extends Record<string, unknown>>(
      sql: string,
      params: SqlBindParam[] = []
    ): Promise<T[]> {
      return executor.getAllAsync<T>(sql, params);
    },
  };
}

export class ExpoSqliteDriver implements SqliteDriver {
  private dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
  private dbInstance: SQLite.SQLiteDatabase | null = null;

  constructor(private readonly dbName: string = OFFLINE_SQLITE_DB_NAME) {}

  private async getDb(): Promise<SQLite.SQLiteDatabase> {
    if (this.dbInstance) return this.dbInstance;
    if (!this.dbPromise) {
      this.dbPromise = SQLite.openDatabaseAsync(this.dbName).then((db) => {
        this.dbInstance = db;
        return db;
      });
    }
    return this.dbPromise;
  }

  async exec(sql: string): Promise<void> {
    const db = await this.getDb();
    await db.execAsync(sql);
  }

  async run(sql: string, params: SqlBindParam[] = []): Promise<{ changes: number }> {
    const db = await this.getDb();
    const res = await db.runAsync(sql, params);
    return { changes: res.changes };
  }

  async getFirst<T extends Record<string, unknown>>(
    sql: string,
    params: SqlBindParam[] = []
  ): Promise<T | null> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<T>(sql, params);
    return row ?? null;
  }

  async getAll<T extends Record<string, unknown>>(
    sql: string,
    params: SqlBindParam[] = []
  ): Promise<T[]> {
    const db = await this.getDb();
    return db.getAllAsync<T>(sql, params);
  }

  async inExclusiveTransaction<T>(
    fn: (execCtx: SqliteExecutionContext) => Promise<T>
  ): Promise<T> {
    const db = await this.getDb();
    let result!: T;
    await db.withExclusiveTransactionAsync(async (txn) => {
      result = await fn(wrapExpoSqliteExecutor(txn));
    });
    return result;
  }

  async close(): Promise<void> {
    const db = this.dbInstance;
    this.dbInstance = null;
    this.dbPromise = null;
    if (db) {
      await db.closeAsync();
    }
  }
}

export function createNativeSqliteStorageAdapter(
  dbName: string = OFFLINE_SQLITE_DB_NAME
): BaseSqliteStorageAdapter {
  return new BaseSqliteStorageAdapter(new ExpoSqliteDriver(dbName), {
    kind: 'sqlite',
    storageName: dbName,
  });
}
