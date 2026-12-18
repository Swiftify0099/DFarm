import { OFFLINE_INDEXEDDB_NAME } from '../security';
import type { OfflineStorageBackend } from '../types';
import { IndexedDBStorageAdapter } from './IndexedDBStorageAdapter.web';
import { InMemoryStorageAdapter } from './InMemoryStorageAdapter';

export function createPlatformStorageAdapter(
  storageName: string = OFFLINE_INDEXEDDB_NAME
): OfflineStorageBackend {
  if (typeof globalThis.indexedDB !== 'undefined') {
    return new IndexedDBStorageAdapter(storageName);
  }
  // Safe SSR fallback during static web export when window.indexedDB is not defined
  return new InMemoryStorageAdapter(storageName);
}
