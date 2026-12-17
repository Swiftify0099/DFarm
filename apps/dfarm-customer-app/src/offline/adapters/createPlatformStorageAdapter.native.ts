import type { OfflineStorageBackend } from '../types';
import { createNativeSqliteStorageAdapter } from './SQLiteStorageAdapter.native';

export function createPlatformStorageAdapter(storageName?: string): OfflineStorageBackend {
  return createNativeSqliteStorageAdapter(storageName);
}
