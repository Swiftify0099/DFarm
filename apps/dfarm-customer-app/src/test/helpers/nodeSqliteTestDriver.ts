import { DatabaseSync } from 'node:sqlite';
import { OFFLINE_SQLITE_DB_NAME } from '../../offline/security';
import {
  BaseSqliteStorageAdapter,
  type SqlBindParam,
  type SqliteDriver,
  type SqliteExecutionContext,
} from '../../offline/adapters/BaseSqliteStorageAdapter';
import { OfflineDatabase } from '../../offline/OfflineDatabase';

function normalizeBindParams(params: SqlBindParam[] = []): SqlBindParam[] {
  return params.map((v) => (v === undefined ? null : v));
}

/**
 * Node 22 built-in `node:sqlite` driver executing real SQLite C-library queries
 * for Jest integration tests (supports both `:memory:` and real on-disk `.sqlite` files).
 */
export class NodeSqliteDriver implements SqliteDriver {
  private readonly db: DatabaseSync;
  private closed = false;

  constructor(filePath = ':memory:') {
    this.db = new DatabaseSync(filePath);
  }

  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  async run(sql: string, params: SqlBindParam[] = []): Promise<{ changes: number }> {
    const stmt = this.db.prepare(sql);
    const res = stmt.run(...normalizeBindParams(params));
    return { changes: Number(res.changes || 0) };
  }

  async getFirst<T extends Record<string, unknown>>(
    sql: string,
    params: SqlBindParam[] = []
  ): Promise<T | null> {
    const stmt = this.db.prepare(sql);
    const row = stmt.get(...normalizeBindParams(params)) as T | undefined;
    return row ?? null;
  }

  async getAll<T extends Record<string, unknown>>(
    sql: string,
    params: SqlBindParam[] = []
  ): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    return stmt.all(...normalizeBindParams(params)) as T[];
  }

  async inExclusiveTransaction<T>(
    fn: (execCtx: SqliteExecutionContext) => Promise<T>
  ): Promise<T> {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = await fn(this);
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // Ignore rollback noise if already rolled back by SQLite
      }
      throw err;
    }
  }

  async close(): Promise<void> {
    if (!this.closed) {
      this.closed = true;
      this.db.close();
    }
  }
}

export function createNodeSqliteOfflineDb(filePath = ':memory:'): OfflineDatabase {
  const adapter = new BaseSqliteStorageAdapter(new NodeSqliteDriver(filePath), {
    kind: 'node-sqlite',
    storageName: filePath === ':memory:' ? OFFLINE_SQLITE_DB_NAME : filePath,
  });
  return new OfflineDatabase(adapter);
}
