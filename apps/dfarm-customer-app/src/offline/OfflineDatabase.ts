import { createPlatformStorageAdapter } from './adapters/createPlatformStorageAdapter';
import type {
  OfflineStorageBackend,
  OfflineStorageKind,
  OfflineTransactionContext,
} from './types';

/**
 * Unified local offline database facade.
 * Wraps the active platform backend (Android: `expo-sqlite`, Web: isolated IndexedDB `ddfarm_customer_offline_v1`,
 * Node/Jest: injectable `node:sqlite` driver via `BaseSqliteStorageAdapter`).
 */
export class OfflineDatabase {
  private readonly backend: OfflineStorageBackend;

  constructor(backend?: OfflineStorageBackend) {
    this.backend = backend || createPlatformStorageAdapter();
  }

  get kind(): OfflineStorageKind {
    return this.backend.kind;
  }

  get storageName(): string {
    return this.backend.storageName;
  }

  get isEncryptedAtRest(): boolean {
    return this.backend.isEncryptedAtRest;
  }

  async initialize(): Promise<void> {
    await this.backend.initialize();
  }

  async withTransaction<T>(fn: (tx: OfflineTransactionContext) => Promise<T>): Promise<T> {
    return this.backend.withTransaction(fn);
  }

  async readOnly<T>(fn: (tx: OfflineTransactionContext) => Promise<T>): Promise<T> {
    return this.backend.readOnly(fn);
  }

  async close(): Promise<void> {
    await this.backend.close();
  }
}

let defaultOfflineDb: OfflineDatabase | null = null;

export function getDefaultOfflineDatabase(): OfflineDatabase {
  if (!defaultOfflineDb) {
    defaultOfflineDb = new OfflineDatabase();
  }
  return defaultOfflineDb;
}

export async function resetDefaultOfflineDatabaseForTests(): Promise<void> {
  if (defaultOfflineDb) {
    await defaultOfflineDb.close();
    defaultOfflineDb = null;
  }
}
