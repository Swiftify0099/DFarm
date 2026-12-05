/**
 * Shared DFarm Collection PWA build, cache & IndexedDB schema constants.
 * Must stay dependency-free so Vite config (Node) and browser runtime share a single source of truth.
 */

export const DFARM_APP_DEFAULT_VERSION = '1.0.0'

export const DFARM_INDEXEDDB_NAME = 'dfarm_collection_local_db'
export const DFARM_INDEXEDDB_SCHEMA_VERSION = 4

export const DFARM_KEYSTORE_DB_NAME = 'dfarm_biometric_keystore_v1'
export const DFARM_KEYSTORE_SCHEMA_VERSION = 1

export const DFARM_CACHE_PREFIXES = {
  SHELL: 'dfarm-shell-',
  RUNTIME: 'dfarm-runtime-',
  WASM: 'dfarm-wasm-models-',
} as const

export const DFARM_WASM_CACHE_NAME = `${DFARM_CACHE_PREFIXES.WASM}v1`
