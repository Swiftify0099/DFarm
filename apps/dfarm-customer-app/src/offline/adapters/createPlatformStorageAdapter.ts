import { OFFLINE_INDEXEDDB_NAME } from '../security';
import type { OfflineStorageBackend } from '../types';
import { IndexedDBStorageAdapter } from './IndexedDBStorageAdapter.web';
import { InMemoryStorageAdapter } from './InMemoryStorageAdapter';

/**
 * Fallback platform factory for TypeScript resolution and Node/Jest environments.
 * Metro native bundles resolve `createPlatformStorageAdapter.native.ts` (`expo-sqlite`);
 * Metro web bundles resolve `createPlatformStorageAdapter.web.ts` (isolated IndexedDB).
 */
export function createPlatformStorageAdapter(storageName?: string): OfflineStorageBackend {
  if (typeof globalThis.indexedDB !== 'undefined') {
    return new IndexedDBStorageAdapter(storageName || OFFLINE_INDEXEDDB_NAME);
  }
  return new InMemoryStorageAdapter(storageName || 'ddfarm_customer_offline_node_fallback');
}
