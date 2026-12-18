import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';
import { File, FileMode } from 'expo-file-system';
import { OFFLINE_SQLITE_DB_NAME } from '../security';
import {
  formatSqlcipherRawHexKeyLiteral,
  NativeSqlcipherKeyManager,
  type SecureKeyStoreBackend,
} from '../nativeKeyManager';
import {
  prepareAndVerifySqlcipherDatabase,
  rotateSqlcipherDatabaseKey,
  type NativeOfflineFileSystemOps,
  type NativeRawSqliteOpener,
  type RawSqlcipherConnection,
} from '../nativeSqlcipherMigration';
import type {
  AtRestEncryptionStatus,
  OfflineStorageBackend,
  OfflineStorageKind,
  OfflineTransactionContext,
} from '../types';
import {
  BaseSqliteStorageAdapter,
  type SqlBindParam,
  type SqliteDriver,
  type SqliteExecutionContext,
} from './BaseSqliteStorageAdapter';

function toPlainFsPath(rawPath: string): string {
  return rawPath.replace(/^file:\/\//i, '').replace(/\/+$/, '');
}

function toFileUri(rawPath: string): string {
  if (/^file:\/\//i.test(rawPath)) return rawPath;
  return rawPath.startsWith('/') ? `file://${rawPath}` : `file:///${rawPath}`;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

export function createExpoSecureStoreBackend(): SecureKeyStoreBackend {
  const options: SecureStore.SecureStoreOptions = {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  };
  return {
    async getItemAsync(key: string): Promise<string | null> {
      return SecureStore.getItemAsync(key, options);
    },
    async setItemAsync(key: string, value: string): Promise<void> {
      await SecureStore.setItemAsync(key, value, options);
    },
    async deleteItemAsync(key: string): Promise<void> {
      await SecureStore.deleteItemAsync(key, options);
    },
  };
}

export function createExpoOfflineFileSystemOps(
  baseDirectory: string = SQLite.defaultDatabaseDirectory
): NativeOfflineFileSystemOps {
  const plainBase = toPlainFsPath(baseDirectory);

  const getPath = (dbName: string): string => `${plainBase}/${dbName.replace(/^\/+/, '')}`;
  const getFile = (dbName: string): File => new File(toFileUri(getPath(dbName)));

  const deleteSingleFile = (fileName: string): void => {
    const file = getFile(fileName);
    if (file.exists) {
      file.delete();
    }
  };

  return {
    async dbExists(dbName: string): Promise<boolean> {
      if (dbName === ':memory:') return false;
      return getFile(dbName).exists;
    },

    async readHeaderHex(dbName: string, byteCount: number): Promise<string> {
      const file = getFile(dbName);
      if (!file.exists) return '';
      const handle = file.open(FileMode.ReadOnly);
      try {
        const bytes = handle.readBytesSync(byteCount);
        return bytesToHex(bytes);
      } finally {
        handle.close();
      }
    },

    getDbFilePath(dbName: string): string {
      return getPath(dbName);
    },

    async copyDbFile(srcDbName: string, destDbName: string): Promise<void> {
      const src = getFile(srcDbName);
      if (!src.exists) {
        throw new Error(`OFFLINE_FS_COPY_MISSING: Source "${srcDbName}" does not exist`);
      }
      const dest = getFile(destDbName);
      if (dest.exists) {
        dest.delete();
      }
      src.copySync(dest);
    },

    async moveDbFile(srcDbName: string, destDbName: string): Promise<void> {
      const src = getFile(srcDbName);
      if (!src.exists) {
        throw new Error(`OFFLINE_FS_MOVE_MISSING: Source "${srcDbName}" does not exist`);
      }
      const dest = getFile(destDbName);
      if (dest.exists) {
        dest.delete();
      }
      src.moveSync(dest);
    },

    async deleteDbAndSidecars(dbName: string): Promise<void> {
      deleteSingleFile(dbName);
      deleteSingleFile(`${dbName}-wal`);
      deleteSingleFile(`${dbName}-shm`);
      deleteSingleFile(`${dbName}-journal`);
    },

    async deleteSidecarsOnly(dbName: string): Promise<void> {
      deleteSingleFile(`${dbName}-wal`);
      deleteSingleFile(`${dbName}-shm`);
      deleteSingleFile(`${dbName}-journal`);
    },
  };
}

export function createExpoRawSqliteOpener(): NativeRawSqliteOpener {
  return {
    async openRawDatabase(dbName: string): Promise<RawSqlcipherConnection> {
      const db = await SQLite.openDatabaseAsync(dbName, { useNewConnection: true });
      return {
        async exec(sql: string): Promise<void> {
          await db.execAsync(sql);
        },
        async getFirst<T extends Record<string, unknown>>(
          sql: string,
          params: Array<string | number | null> = []
        ): Promise<T | null> {
          const row = await db.getFirstAsync<T>(sql, params);
          return row ?? null;
        },
        async getAll<T extends Record<string, unknown>>(
          sql: string,
          params: Array<string | number | null> = []
        ): Promise<T[]> {
          return db.getAllAsync<T>(sql, params);
        },
        async close(): Promise<void> {
          await db.closeAsync();
        },
      };
    },
  };
}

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

/**
 * Native `expo-sqlite` driver that opens an isolated SQLCipher-keyed handle and
 * serializes exclusive transactions on the SAME keyed connection (avoiding `Transaction.createAsync`,
 * which opens an unkeyed connection in `expo-sqlite`).
 */
export class ExpoSqliteDriver implements SqliteDriver {
  private dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
  private dbInstance: SQLite.SQLiteDatabase | null = null;
  private activeHexKey: string | null = null;
  private opMutex: Promise<void> = Promise.resolve();

  constructor(private readonly dbName: string = OFFLINE_SQLITE_DB_NAME) {}

  setActiveHexKey(hexKey: string | null): void {
    this.activeHexKey = hexKey;
  }

  private async withLock<T>(fn: () => Promise<T>): Promise<T> {
    const prev = this.opMutex;
    let release!: () => void;
    this.opMutex = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private async getDb(): Promise<SQLite.SQLiteDatabase> {
    if (!this.activeHexKey) {
      throw new Error(
        'OFFLINE_DB_NOT_UNLOCKED: SQLCipher encryption key must be verified before opening database handle'
      );
    }
    if (this.dbInstance) return this.dbInstance;
    if (!this.dbPromise) {
      const keyLiteral = formatSqlcipherRawHexKeyLiteral(this.activeHexKey);
      this.dbPromise = (async () => {
        const db = await SQLite.openDatabaseAsync(this.dbName, { useNewConnection: true });
        try {
          await db.execAsync(`PRAGMA key = ${keyLiteral};`);
          const cipherRow = await db.getFirstAsync<{ cipher_version?: string }>(
            'PRAGMA cipher_version;'
          );
          if (!cipherRow?.cipher_version) {
            throw new Error('SQLCIPHER_UNAVAILABLE: PRAGMA cipher_version returned empty');
          }
          await db.execAsync('PRAGMA foreign_keys = ON;');
          this.dbInstance = db;
          return db;
        } catch (err) {
          this.dbPromise = null;
          this.dbInstance = null;
          try {
            await db.closeAsync();
          } catch {
            // Ignore close errors during failed open
          }
          throw err;
        }
      })();
    }
    return this.dbPromise;
  }

  async exec(sql: string): Promise<void> {
    return this.withLock(async () => {
      const db = await this.getDb();
      await db.execAsync(sql);
    });
  }

  async run(sql: string, params: SqlBindParam[] = []): Promise<{ changes: number }> {
    return this.withLock(async () => {
      const db = await this.getDb();
      const res = await db.runAsync(sql, params);
      return { changes: res.changes };
    });
  }

  async getFirst<T extends Record<string, unknown>>(
    sql: string,
    params: SqlBindParam[] = []
  ): Promise<T | null> {
    return this.withLock(async () => {
      const db = await this.getDb();
      const row = await db.getFirstAsync<T>(sql, params);
      return row ?? null;
    });
  }

  async getAll<T extends Record<string, unknown>>(
    sql: string,
    params: SqlBindParam[] = []
  ): Promise<T[]> {
    return this.withLock(async () => {
      const db = await this.getDb();
      return db.getAllAsync<T>(sql, params);
    });
  }

  async inExclusiveTransaction<T>(
    fn: (execCtx: SqliteExecutionContext) => Promise<T>
  ): Promise<T> {
    return this.withLock(async () => {
      const db = await this.getDb();
      await db.execAsync('BEGIN IMMEDIATE;');
      try {
        const result = await fn(wrapExpoSqliteExecutor(db));
        await db.execAsync('COMMIT;');
        return result;
      } catch (err) {
        try {
          await db.execAsync('ROLLBACK;');
        } catch {
          // SQLite may have already rolled back
        }
        throw err;
      }
    });
  }

  async close(): Promise<void> {
    await this.withLock(async () => {
      const db = this.dbInstance;
      this.dbInstance = null;
      this.dbPromise = null;
      if (db) {
        await db.closeAsync();
      }
    });
  }
}

export class NativeSqlcipherStorageAdapter implements OfflineStorageBackend {
  readonly kind: OfflineStorageKind = 'sqlite';
  readonly storageName: string;
  readonly strictNonSensitiveAllowlistEnforced = true;

  private readonly driver: ExpoSqliteDriver;
  private readonly baseAdapter: BaseSqliteStorageAdapter;
  private readonly keyManager: NativeSqlcipherKeyManager;
  private readonly fsOps: NativeOfflineFileSystemOps;
  private readonly rawOpener: NativeRawSqliteOpener;

  private verifiedEncrypted = false;
  private verifiedAlgorithm: string | null = null;
  private verifiedEncryptionVersion = 0;
  private verifiedKeyProvider = 'expo-secure-store';
  private verifiedAt: string | null = null;
  private activeKeyVer: number | null = null;
  private activeHexKey: string | null = null;
  private verifiedSqlcipherVersion: string | null = null;
  private rotationInProgress = false;
  private inFlightOperations = 0;
  private initPromise: Promise<void> | null = null;

  constructor(
    dbName: string = OFFLINE_SQLITE_DB_NAME,
    deps?: {
      keyStore?: SecureKeyStoreBackend;
      fsOps?: NativeOfflineFileSystemOps;
      rawOpener?: NativeRawSqliteOpener;
    }
  ) {
    this.storageName = dbName;
    this.driver = new ExpoSqliteDriver(dbName);
    this.baseAdapter = new BaseSqliteStorageAdapter(this.driver, {
      kind: 'sqlite',
      storageName: dbName,
    });
    this.keyManager = new NativeSqlcipherKeyManager(
      deps?.keyStore || createExpoSecureStoreBackend(),
      dbName
    );
    this.fsOps = deps?.fsOps || createExpoOfflineFileSystemOps();
    this.rawOpener = deps?.rawOpener || createExpoRawSqliteOpener();
  }

  get isEncryptedAtRest(): boolean {
    return this.verifiedEncrypted;
  }

  get encryptionAlgorithm(): string | null {
    return this.verifiedAlgorithm;
  }

  get encryptionVersion(): number {
    return this.verifiedEncryptionVersion;
  }

  get keyManagementProvider(): string {
    return this.verifiedEncrypted
      ? this.verifiedKeyProvider
      : 'expo-secure-store-unverified';
  }

  get lastEncryptionVerificationAt(): string | null {
    return this.verifiedAt;
  }

  get isPayloadEncrypted(): boolean {
    return this.verifiedEncrypted;
  }

  get isHardwareBackedEncryption(): boolean {
    return this.verifiedEncrypted;
  }

  get activeKeyVersion(): number | null {
    return this.activeKeyVer;
  }

  getEncryptionStatus(): AtRestEncryptionStatus {
    return {
      isEncryptedAtRest: this.verifiedEncrypted,
      encryptionAlgorithm: this.verifiedAlgorithm,
      encryptionVersion: this.verifiedEncryptionVersion,
      keyManagementProvider: this.keyManagementProvider,
      lastEncryptionVerificationAt: this.verifiedAt,
      isPayloadEncrypted: this.verifiedEncrypted,
      isHardwareBackedEncryption: this.verifiedEncrypted,
      activeKeyVersion: this.activeKeyVer,
      sqlcipherVersion: this.verifiedSqlcipherVersion,
      strictNonSensitiveAllowlistEnforced: this.strictNonSensitiveAllowlistEnforced,
    };
  }

  async initialize(): Promise<void> {
    if (this.verifiedEncrypted && this.activeHexKey) {
      await this.baseAdapter.initialize();
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = this.performInitialize().finally(() => {
      this.initPromise = null;
    });
    return this.initPromise;
  }

  private async performInitialize(): Promise<void> {
    this.verifiedEncrypted = false;
    this.verifiedAlgorithm = null;
    this.verifiedEncryptionVersion = 0;
    this.verifiedAt = null;
    this.verifiedSqlcipherVersion = null;
    this.driver.setActiveHexKey(null);
    await this.driver.close();

    const prepared = await prepareAndVerifySqlcipherDatabase(
      this.storageName,
      this.keyManager,
      this.fsOps,
      this.rawOpener
    );

    this.activeKeyVer = prepared.activeKeyVersion;
    this.activeHexKey = prepared.hexKey;
    this.driver.setActiveHexKey(prepared.hexKey);

    await this.baseAdapter.initialize();

    const postInitCheck = await this.driver.getFirst<{ integrity_check?: string }>(
      'PRAGMA integrity_check;'
    );
    if (!postInitCheck || String(postInitCheck.integrity_check).toLowerCase() !== 'ok') {
      await this.driver.close();
      this.driver.setActiveHexKey(null);
      this.activeHexKey = null;
      throw new Error(
        `OFFLINE_DB_POST_INIT_INTEGRITY_FAILED: ${String(postInitCheck?.integrity_check)}`
      );
    }

    this.verifiedEncrypted = true;
    this.verifiedAlgorithm = 'SQLCipher-AES-256-CBC-HMAC-SHA512';
    this.verifiedEncryptionVersion = 1;
    this.verifiedKeyProvider = 'expo-secure-store';
    this.verifiedAt = prepared.verifiedAt;
    this.verifiedSqlcipherVersion = prepared.sqlcipherVersion;
  }

  private assertNotRotating(): void {
    if (this.rotationInProgress) {
      throw new Error(
        'OFFLINE_DB_ROTATION_IN_PROGRESS: Local reads and writes are paused while encryption key rotation completes'
      );
    }
  }

  async withTransaction<T>(fn: (tx: OfflineTransactionContext) => Promise<T>): Promise<T> {
    this.assertNotRotating();
    await this.initialize();
    this.assertNotRotating();
    this.inFlightOperations += 1;
    try {
      return await this.baseAdapter.withTransaction(fn);
    } finally {
      this.inFlightOperations -= 1;
    }
  }

  async readOnly<T>(fn: (tx: OfflineTransactionContext) => Promise<T>): Promise<T> {
    this.assertNotRotating();
    await this.initialize();
    this.assertNotRotating();
    this.inFlightOperations += 1;
    try {
      return await this.baseAdapter.readOnly(fn);
    } finally {
      this.inFlightOperations -= 1;
    }
  }

  async rotateEncryptionKey(options?: {
    onPauseSync?: () => Promise<void> | void;
    onResumeSync?: () => Promise<void> | void;
  }): Promise<{ previousKeyVersion: number; activeKeyVersion: number }> {
    await this.initialize();
    if (this.rotationInProgress) {
      throw new Error('OFFLINE_DB_ROTATION_IN_PROGRESS: Key rotation is already running');
    }
    if (!this.verifiedEncrypted || !this.activeHexKey || !this.activeKeyVer) {
      throw new Error(
        'OFFLINE_DB_NOT_VERIFIED: Cannot rotate encryption key before encrypted database is initialized and verified'
      );
    }

    this.rotationInProgress = true;
    try {
      if (options?.onPauseSync) {
        await options.onPauseSync();
      }
      // Wait briefly for any active in-flight query/transaction to drain cleanly.
      const waitStart = Date.now();
      while (this.inFlightOperations > 0) {
        if (Date.now() - waitStart > 10_000) {
          throw new Error(
            'OFFLINE_DB_ROTATION_BUSY_TIMEOUT: Timed out waiting for active offline database transactions to settle'
          );
        }
        await new Promise((r) => setTimeout(r, 20));
      }

      await this.driver.close();

      const rotated = await rotateSqlcipherDatabaseKey(
        this.storageName,
        this.keyManager,
        this.fsOps,
        this.rawOpener,
        this.activeKeyVer,
        this.activeHexKey
      );

      this.activeKeyVer = rotated.activeKeyVersion;
      this.activeHexKey = rotated.newHexKey;
      this.driver.setActiveHexKey(rotated.newHexKey);
      this.verifiedAt = rotated.verifiedAt;
      this.verifiedSqlcipherVersion = rotated.sqlcipherVersion;

      // Reopen primary driver handle on new rotated key and verify schema availability.
      await this.driver.getFirst<{ integrity_check?: string }>('PRAGMA integrity_check;');

      return {
        previousKeyVersion: rotated.previousKeyVersion,
        activeKeyVersion: rotated.activeKeyVersion,
      };
    } finally {
      this.rotationInProgress = false;
      if (options?.onResumeSync) {
        await options.onResumeSync();
      }
    }
  }

  async close(): Promise<void> {
    await this.driver.close();
    this.verifiedEncrypted = false;
    this.driver.setActiveHexKey(null);
    this.activeHexKey = null;
  }
}

export function createNativeSqliteStorageAdapter(
  dbName: string = OFFLINE_SQLITE_DB_NAME
): OfflineStorageBackend {
  return new NativeSqlcipherStorageAdapter(dbName);
}
