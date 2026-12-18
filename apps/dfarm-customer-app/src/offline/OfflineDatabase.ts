import { createPlatformStorageAdapter } from './adapters/createPlatformStorageAdapter';
import type {
  AtRestEncryptionStatus,
  OfflineStorageBackend,
  OfflineStorageKind,
  OfflineTransactionContext,
} from './types';

/**
 * Unified local offline database facade.
 * Wraps the active platform backend (Android: `expo-sqlite` SQLCipher,
 * Web: isolated IndexedDB `ddfarm_customer_offline_v1` with WebCrypto AES-GCM payloads,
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

  get encryptionAlgorithm(): string | null {
    return this.getEncryptionStatus().encryptionAlgorithm;
  }

  get encryptionVersion(): number {
    return this.getEncryptionStatus().encryptionVersion;
  }

  get keyManagementProvider(): string {
    return this.getEncryptionStatus().keyManagementProvider;
  }

  get lastEncryptionVerificationAt(): string | null {
    return this.getEncryptionStatus().lastEncryptionVerificationAt;
  }

  get strictNonSensitiveAllowlistEnforced(): boolean {
    return this.getEncryptionStatus().strictNonSensitiveAllowlistEnforced;
  }

  getEncryptionStatus(): AtRestEncryptionStatus {
    if (typeof this.backend.getEncryptionStatus === 'function') {
      return this.backend.getEncryptionStatus();
    }
    return {
      isEncryptedAtRest: this.backend.isEncryptedAtRest,
      encryptionAlgorithm: this.backend.encryptionAlgorithm ?? null,
      encryptionVersion: this.backend.encryptionVersion ?? 0,
      keyManagementProvider: this.backend.keyManagementProvider ?? 'none',
      lastEncryptionVerificationAt: this.backend.lastEncryptionVerificationAt ?? null,
      isPayloadEncrypted: this.backend.isPayloadEncrypted ?? false,
      isHardwareBackedEncryption: this.backend.isHardwareBackedEncryption ?? false,
      activeKeyVersion: this.backend.activeKeyVersion ?? null,
      sqlcipherVersion: null,
      strictNonSensitiveAllowlistEnforced:
        this.backend.strictNonSensitiveAllowlistEnforced ?? !this.isEncryptedAtRest,
    };
  }

  async rotateEncryptionKey(options?: {
    onPauseSync?: () => Promise<void> | void;
    onResumeSync?: () => Promise<void> | void;
  }): Promise<{ previousKeyVersion: number; activeKeyVersion: number }> {
    if (typeof this.backend.rotateEncryptionKey !== 'function') {
      throw new Error(
        `OFFLINE_KEY_ROTATION_UNSUPPORTED: Storage backend "${this.backend.kind}" does not support encryption key rotation`
      );
    }
    return this.backend.rotateEncryptionKey(options);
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
