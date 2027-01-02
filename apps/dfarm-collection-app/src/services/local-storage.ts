// DFarm Collection App — Industrial-Grade IndexedDB Local-First Persistence Engine
// Strictly commits all milk intake transactions locally before initiating any cloud relay
// Guarantees atomic multi-store writes, strict durability, and complete offline operational cache

import type {
  ActiveCollectionSession,
  CollectionTransaction,
  CustomerIdentity,
  DairyDebitCardSession,
  DairyMilkSaleQueueItem,
  DairySalesRateConfigDTO,
  DirectorySyncMetadata,
  MilkCategory,
  OfflineQueueItem,
  ProvisionalCustomerLocalRecord,
  RateChartCacheItem,
  SnfFormulaConfigDTO,
  SyncMetadataItem,
  SyncQueueStatus,
  TransactionSyncStatus,
} from '@/types'
import {
  DEFAULT_DAIRY_TIMEZONE,
  DEFAULT_SNF_FORMULA_CONFIG,
  evaluateRateChartEligibility,
  formatDateInTimeZone,
  normalizeRfidUid,
  resolveShiftInTimeZone,
  type ShiftScheduleBoundaries,
  type CustomerParticipationSummaryDTO,
} from '@dfarm/shared-types'
import type { EncryptedEmbeddingRecord } from './biometric-keystore'
import { DFARM_INDEXEDDB_NAME, DFARM_INDEXEDDB_SCHEMA_VERSION } from '@/config/pwa-constants'
import { getAppBuildInfo, pwaService } from './pwa-service'

const DB_NAME = DFARM_INDEXEDDB_NAME
const DB_VERSION = DFARM_INDEXEDDB_SCHEMA_VERSION
const IDB_COORDINATION_CHANNEL = 'dfarm_idb_coordination_v1'
const IDB_UPGRADE_BLOCKED_TIMEOUT_MS = 4500

export interface SchemaMigrationStep {
  version: number
  name: string
  up: (db: IDBDatabase, tx: IDBTransaction) => void
}

export interface SchemaMigrationRecord {
  version: number
  name: string
  appliedAt: string
  status: 'APPLIED'
  appVersion: string
  buildVersion: string
  storesCount: number
}

export interface IndexedDbMigrationStatus {
  dbName: string
  targetSchemaVersion: number
  currentSchemaVersion: number | null
  previousSchemaVersion: number | null
  state: 'UNINITIALIZED' | 'MIGRATING' | 'READY' | 'BLOCKED' | 'FAILED' | 'VERSION_MISMATCH'
  appliedMigrations: number[]
  lastError: string | null
  blockedByOtherTab: boolean
}

function ensureStoreAndIndexes(
  db: IDBDatabase,
  tx: IDBTransaction,
  storeName: string,
  options: IDBObjectStoreParameters,
  indexes: Array<{ name: string; keyPath: string | string[]; options?: IDBIndexParameters }> = []
): IDBObjectStore {
  const store = db.objectStoreNames.contains(storeName)
    ? tx.objectStore(storeName)
    : db.createObjectStore(storeName, options)

  for (const idx of indexes) {
    if (!store.indexNames.contains(idx.name)) {
      store.createIndex(idx.name, idx.keyPath, idx.options || { unique: false })
    }
  }
  return store
}

export const CORE_INDEXEDDB_MIGRATIONS: SchemaMigrationStep[] = [
  {
    version: 1,
    name: 'initial_collection_and_offline_stores',
    up: (db, tx) => {
      ensureStoreAndIndexes(db, tx, 'offline_queue', { keyPath: 'eventId' }, [
        { name: 'clientIntakeUuid', keyPath: 'clientIntakeUuid' },
        { name: 'status', keyPath: 'status' },
        { name: 'timestamp', keyPath: 'timestamp' },
      ])
      ensureStoreAndIndexes(db, tx, 'completed_transactions', { keyPath: 'id' }, [
        { name: 'timestamp', keyPath: 'timestamp' },
        { name: 'syncStatus', keyPath: 'syncStatus' },
        { name: 'customerId', keyPath: 'customerId' },
        { name: 'sessionId', keyPath: 'sessionId' },
        { name: 'clientIntakeUuid', keyPath: 'clientIntakeUuid' },
      ])
      ensureStoreAndIndexes(db, tx, 'active_session', { keyPath: 'id' })
      ensureStoreAndIndexes(db, tx, 'customers_cache', { keyPath: 'id' }, [
        { name: 'customerCode', keyPath: 'customerCode' },
        { name: 'rfidCardUid', keyPath: 'rfidCardUid' },
        { name: 'dairyId', keyPath: 'dairyId' },
      ])
      ensureStoreAndIndexes(db, tx, 'rate_charts_cache', { keyPath: 'id' }, [
        { name: 'milkCategory', keyPath: 'milkCategory' },
        { name: 'dairyId', keyPath: 'dairyId' },
      ])
      ensureStoreAndIndexes(db, tx, 'sync_metadata', { keyPath: 'key' })
    },
  },
  {
    version: 2,
    name: 'biometric_templates_and_provisional_customers',
    up: (db, tx) => {
      ensureStoreAndIndexes(db, tx, 'face_templates_encrypted', { keyPath: 'id' }, [
        { name: 'dairyId', keyPath: 'dairyId' },
        { name: 'customerId', keyPath: 'customerId' },
      ])
      ensureStoreAndIndexes(
        db,
        tx,
        'pending_customer_registrations',
        { keyPath: 'provisionalClientUuid' },
        [
          { name: 'dairyId', keyPath: 'dairyId' },
          { name: 'reconciliationStatus', keyPath: 'reconciliationStatus' },
        ]
      )
      ensureStoreAndIndexes(db, tx, 'directory_sync_meta', { keyPath: 'key' })
    },
  },
  {
    version: 3,
    name: 'dairy_debit_cards_and_sales_queue',
    up: (db, tx) => {
      ensureStoreAndIndexes(db, tx, 'dairy_debit_cards_cache', { keyPath: 'cardUid' }, [
        { name: 'dairyId', keyPath: 'dairyId' },
      ])
      ensureStoreAndIndexes(db, tx, 'dairy_sales_rates_cache', { keyPath: 'id' }, [
        { name: 'dairyId', keyPath: 'dairyId' },
      ])
      ensureStoreAndIndexes(db, tx, 'snf_formula_cache', { keyPath: 'key' })
      ensureStoreAndIndexes(db, tx, 'dairy_sales_queue', { keyPath: 'idempotencyKey' }, [
        { name: 'dairyId', keyPath: 'dairyId' },
        { name: 'status', keyPath: 'status' },
      ])
    },
  },
  {
    version: 4,
    name: 'additive_schema_migrations_ledger_and_query_indexes',
    up: (db, tx) => {
      ensureStoreAndIndexes(db, tx, 'schema_migrations', { keyPath: 'version' })
      ensureStoreAndIndexes(db, tx, 'offline_queue', { keyPath: 'eventId' }, [
        { name: 'syncQueueStatus', keyPath: 'syncQueueStatus' },
      ])
      ensureStoreAndIndexes(db, tx, 'completed_transactions', { keyPath: 'id' }, [
        { name: 'dairyId', keyPath: 'dairyId' },
      ])
      ensureStoreAndIndexes(
        db,
        tx,
        'pending_customer_registrations',
        { keyPath: 'provisionalClientUuid' },
        [{ name: 'createdAt', keyPath: 'createdAt' }]
      )
    },
  },
]

export class LocalCollectionDB {
  private db: IDBDatabase | null = null
  private initPromise: Promise<IDBDatabase> | null = null
  private dbName: string
  private targetVersion: number
  private extraMigrations: SchemaMigrationStep[]
  private txCounter = 0
  private activeWriteTxCount = 0
  private coordinationChannel: BroadcastChannel | null = null
  private migrationStatus: IndexedDbMigrationStatus

  constructor(options?: {
    dbName?: string
    targetVersion?: number
    extraMigrations?: SchemaMigrationStep[]
  }) {
    this.dbName = options?.dbName || DB_NAME
    this.targetVersion = options?.targetVersion ?? DB_VERSION
    this.extraMigrations = options?.extraMigrations || []
    this.migrationStatus = {
      dbName: this.dbName,
      targetSchemaVersion: this.targetVersion,
      currentSchemaVersion: null,
      previousSchemaVersion: null,
      state: 'UNINITIALIZED',
      appliedMigrations: [],
      lastError: null,
      blockedByOtherTab: false,
    }
    this.setupCoordinationChannel()
  }

  private setupCoordinationChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return
    try {
      this.coordinationChannel = new BroadcastChannel(IDB_COORDINATION_CHANNEL)
      this.coordinationChannel.onmessage = (evt: MessageEvent) => {
        const msg = evt.data
        if (!msg || typeof msg !== 'object') return
        if (msg.type === 'IDB_CLOSE_FOR_UPGRADE' && msg.dbName === this.dbName) {
          if (this.db && this.activeWriteTxCount === 0) {
            this.db.close()
            this.db = null
            this.initPromise = null
          }
        }
      }
    } catch {
      this.coordinationChannel = null
    }
  }

  public getMigrationStatus(): IndexedDbMigrationStatus {
    return {
      ...this.migrationStatus,
      appliedMigrations: [...this.migrationStatus.appliedMigrations],
    }
  }

  public async ensureDatabaseReady(): Promise<IndexedDbMigrationStatus> {
    await this.init()
    return this.getMigrationStatus()
  }

  public closeConnection(): void {
    if (this.db) {
      this.db.close()
      this.db = null
    }
    this.initPromise = null
  }

  /**
   * Initializes or safely upgrades the local IndexedDB database.
   * Executes strictly additive, atomic versioned migrations inside the IDB versionchange
   * transaction without ever deleting or clearing existing customer/collection data.
   */
  public async init(): Promise<IDBDatabase> {
    if (this.db) return this.db
    if (this.initPromise) return this.initPromise

    const migrationOpKey = `idb-migration-${this.dbName}`

    this.initPromise = new Promise((resolve, reject) => {
      let settled = false
      let blockedTimer: ReturnType<typeof setTimeout> | null = null
      let migrationFailedError: Error | null = null
      const executedStepRecords: SchemaMigrationRecord[] = []

      const cleanupTimersAndLocks = () => {
        if (blockedTimer) {
          clearTimeout(blockedTimer)
          blockedTimer = null
        }
        pwaService.endCriticalOperation(migrationOpKey)
      }

      const failInit = (err: Error, state: IndexedDbMigrationStatus['state'] = 'FAILED') => {
        if (settled) return
        settled = true
        cleanupTimersAndLocks()
        this.initPromise = null
        this.migrationStatus.state = state
        this.migrationStatus.lastError = err.message
        reject(err)
      }

      let request: IDBOpenDBRequest
      try {
        request = indexedDB.open(this.dbName, this.targetVersion)
      } catch (openErr: any) {
        const err = openErr instanceof Error ? openErr : new Error(String(openErr))
        const isVersionErr = (openErr as any)?.name === 'VersionError'
        failInit(err, isVersionErr ? 'VERSION_MISMATCH' : 'FAILED')
        return
      }

      request.onupgradeneeded = (event) => {
        const reqTarget = event.target as IDBOpenDBRequest
        const db = reqTarget.result
        const tx = reqTarget.transaction
        const oldVersion = event.oldVersion

        this.migrationStatus.previousSchemaVersion = oldVersion
        this.migrationStatus.state = 'MIGRATING'
        this.migrationStatus.lastError = null
        pwaService.beginCriticalOperation(migrationOpKey, `Upgrading IndexedDB schema (${oldVersion} -> ${this.targetVersion})`)

        if (!tx) {
          migrationFailedError = new Error('IndexedDB upgrade transaction unavailable')
          return
        }

        console.info(`[IndexedDB] Upgrading schema from version ${oldVersion} to ${this.targetVersion}`)

        const allSteps = [...CORE_INDEXEDDB_MIGRATIONS, ...this.extraMigrations].sort(
          (a, b) => a.version - b.version
        )
        const pendingSteps = allSteps.filter(
          (step) => step.version > oldVersion && step.version <= this.targetVersion
        )

        tx.onabort = () => {
          const reason =
            migrationFailedError ||
            tx.error ||
            new Error(`IndexedDB migration aborted cleanly from v${oldVersion} to v${this.targetVersion}; existing data preserved.`)
          console.error('[IndexedDB] Upgrade transaction aborted safely:', reason.message)
          failInit(reason, 'FAILED')
        }

        try {
          const buildInfo = getAppBuildInfo()
          const nowIso = new Date().toISOString()

          for (const step of pendingSteps) {
            step.up(db, tx)
            executedStepRecords.push({
              version: step.version,
              name: step.name,
              appliedAt: nowIso,
              status: 'APPLIED',
              appVersion: buildInfo.appVersion,
              buildVersion: buildInfo.buildVersion,
              storesCount: db.objectStoreNames.length,
            })
          }

          if (db.objectStoreNames.contains('schema_migrations')) {
            const migStore = tx.objectStore('schema_migrations')
            for (const rec of executedStepRecords) {
              migStore.put(rec)
            }
          }
        } catch (stepErr: any) {
          migrationFailedError =
            stepErr instanceof Error ? stepErr : new Error(String(stepErr || 'IndexedDB schema migration failed'))
          console.error('[IndexedDB] Schema migration step failed; aborting upgrade to preserve existing data:', migrationFailedError)
          try {
            tx.abort()
          } catch {
            // Ignore abort error if transaction already aborted
          }
        }
      }

      request.onsuccess = () => {
        if (settled) {
          request.result?.close()
          return
        }
        if (migrationFailedError) {
          request.result?.close()
          failInit(migrationFailedError, 'FAILED')
          return
        }

        settled = true
        cleanupTimersAndLocks()
        this.db = request.result
        this.migrationStatus.currentSchemaVersion = this.db.version
        this.migrationStatus.state = 'READY'
        this.migrationStatus.blockedByOtherTab = false
        this.migrationStatus.lastError = null
        if (executedStepRecords.length > 0) {
          this.migrationStatus.appliedMigrations = executedStepRecords.map((r) => r.version)
        }

        // Handle version change / closing gracefully from another tab
        this.db.onversionchange = () => {
          console.warn('[IndexedDB] Database version change detected, closing active connection.')
          this.db?.close()
          this.db = null
          this.initPromise = null
        }

        resolve(this.db)
      }

      request.onerror = () => {
        const reqErr = request.error || new Error('Failed to open local IndexedDB')
        const isVersionMismatch =
          reqErr?.name === 'VersionError' ||
          String(reqErr?.message || '').toLowerCase().includes('less than the existing version')
        if (isVersionMismatch) {
          // Newer schema exists in browser storage than this older bundle expects.
          // NEVER delete the database; preserve all data and ask PWA service to check for newer build.
          console.error('[IndexedDB] Version mismatch (older code opening newer DB). Preserving DB and checking for app update.')
          void pwaService.checkForUpdates(true)
          failInit(reqErr, 'VERSION_MISMATCH')
          return
        }
        failInit(migrationFailedError || reqErr, 'FAILED')
      }

      request.onblocked = () => {
        console.warn('[IndexedDB] Database upgrade blocked by another active connection.')
        this.migrationStatus.state = 'BLOCKED'
        this.migrationStatus.blockedByOtherTab = true
        try {
          this.coordinationChannel?.postMessage({
            type: 'IDB_CLOSE_FOR_UPGRADE',
            dbName: this.dbName,
          })
        } catch {
          // Ignore broadcast error
        }
        if (!blockedTimer) {
          blockedTimer = setTimeout(() => {
            failInit(
              new Error('INDEXEDDB_UPGRADE_BLOCKED: Another open tab prevented schema migration.'),
              'BLOCKED'
            )
          }, IDB_UPGRADE_BLOCKED_TIMEOUT_MS)
        }
      }
    })

    return this.initPromise
  }

  /**
   * Helper to open an IDB transaction with strict durability when supported by Chromium.
   * Registers readwrite transactions as critical operations so PWA reload never aborts mid-commit.
   */
  private getTransaction(storeNames: string | string[], mode: IDBTransactionMode): IDBTransaction {
    if (!this.db) {
      throw new Error('IndexedDB not initialized. Call init() first.')
    }
    const names = Array.isArray(storeNames) ? storeNames : [storeNames]
    let tx: IDBTransaction
    try {
      // W3C spec supports { durability: 'strict' } on readwrite transactions
      if (mode === 'readwrite') {
        tx = (this.db as any).transaction(names, mode, { durability: 'strict' })
      } else {
        tx = this.db.transaction(names, mode)
      }
    } catch {
      // Fallback for browsers or test environments without durability options support
      tx = this.db.transaction(names, mode)
    }

    if (mode === 'readwrite') {
      const txOpKey = `idb-tx-${++this.txCounter}`
      let released = false
      this.activeWriteTxCount++
      pwaService.beginCriticalOperation(txOpKey, `IndexedDB write (${names.join(', ')})`)
      const release = () => {
        if (released) return
        released = true
        this.activeWriteTxCount = Math.max(0, this.activeWriteTxCount - 1)
        pwaService.endCriticalOperation(txOpKey)
      }
      if (typeof tx.addEventListener === 'function') {
        tx.addEventListener('complete', release, { once: true })
        tx.addEventListener('error', release, { once: true })
        tx.addEventListener('abort', release, { once: true })
      } else {
        queueMicrotask(release)
      }
    }

    return tx
  }

  public async getSchemaMigrations(): Promise<SchemaMigrationRecord[]> {
    await this.init()
    if (!this.db?.objectStoreNames.contains('schema_migrations')) {
      return []
    }
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('schema_migrations', 'readonly')
        const req = tx.objectStore('schema_migrations').getAll()
        req.onsuccess = () => resolve((req.result || []) as SchemaMigrationRecord[])
        req.onerror = () => reject(req.error || new Error('Failed reading schema migrations'))
      } catch (err) {
        reject(err)
      }
    })
  }

  // ============================================================================
  // TASK 1 & 2: ATOMIC MULTI-STORE INTAKE PERSISTENCE
  // ============================================================================

  /**
   * Saves a finalized milk intake transaction atomically across BOTH stores:
   * 1. 'completed_transactions' (permanent local journal)
   * 2. 'offline_queue' (pending upstream synchronization)
   *
   * ACID Guarantees:
   * - Both writes execute in ONE readwrite transaction.
   * - Resolves ONLY after tx.oncomplete event confirms disk flush.
   * - If either put() fails or the transaction aborts, the entire transaction rolls back.
   */
  public async saveIntakeAtomically(
    txn: CollectionTransaction,
    queueItem: OfflineQueueItem
  ): Promise<{ transaction: CollectionTransaction; queueItem: OfflineQueueItem }> {
    await this.init()

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction(['completed_transactions', 'offline_queue'], 'readwrite')

        tx.oncomplete = () => {
          resolve({ transaction: txn, queueItem })
        }

        tx.onerror = (evt) => {
          const err = tx.error || (evt.target as any)?.error || new Error('Atomic IndexedDB save transaction failed')
          reject(err)
        }

        tx.onabort = () => {
          const err = tx.error || new Error('Atomic IndexedDB save transaction aborted')
          reject(err)
        }

        const completedStore = tx.objectStore('completed_transactions')
        const queueStore = tx.objectStore('offline_queue')

        completedStore.put(txn)
        queueStore.put(queueItem)
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Updates a locally committed transaction upon server acknowledgement:
   * - Marks completed_transactions row as 'SYNCED_CLOUD' with serverTransactionId and receiptNumber.
   * - Removes the corresponding entry from offline_queue.
   * Both operations commit atomically in a single transaction.
   */
  public async markTransactionSynced(
    clientIntakeUuid: string,
    serverData: {
      serverTransactionId?: string
      receiptNumber?: string
      syncedAt?: string
    }
  ): Promise<void> {
    await this.init()

    return new Promise((resolve, reject) => {
      try {
        let abortReason: Error | null = null
        const tx = this.getTransaction(['completed_transactions', 'offline_queue'], 'readwrite')

        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(abortReason || tx.error || new Error('Failed to update synced transaction in IndexedDB'))
        tx.onabort = (e: any) =>
          reject(abortReason || tx.error || (e?.target as any)?.error || new Error('Sync acknowledgement transaction aborted'))

        const completedStore = tx.objectStore('completed_transactions')
        const queueStore = tx.objectStore('offline_queue')

        // 1. Fetch current record in completed_transactions
        const getReq = completedStore.get(clientIntakeUuid)
        getReq.onsuccess = () => {
          const existing = getReq.result as CollectionTransaction | undefined
          if (!existing) {
            // CRITICAL INTEGRITY SAFEGUARD (Priority 3):
            // Abort immediately and do NOT delete queue item if completed record is missing!
            abortReason = new Error(
              `[markTransactionSynced] Cannot mark non-existent transaction as synced: ${clientIntakeUuid}`
            )
            try {
              tx.abort()
            } catch {
              // Ignore if already aborted
            }
            reject(abortReason)
            return
          }

          // 2. Safely update completed_transactions
          existing.syncStatus = 'SYNCED_CLOUD'
          if (serverData.serverTransactionId) {
            existing.serverTransactionId = serverData.serverTransactionId
          }
          if (serverData.receiptNumber) {
            existing.receiptNumber = serverData.receiptNumber
          }
          existing.syncedAt = serverData.syncedAt || new Date().toISOString()
          completedStore.put(existing)

          // 3. ONLY delete from offline_queue after verifying completed transaction was updated
          queueStore.delete(`EVT-${clientIntakeUuid}`)
          queueStore.delete(clientIntakeUuid)

          if (queueStore.indexNames.contains('clientIntakeUuid')) {
            const idx = queueStore.index('clientIntakeUuid')
            const idxReq = idx.openCursor(IDBKeyRange.only(clientIntakeUuid))
            idxReq.onsuccess = (e) => {
              const cursor = (e.target as IDBRequest<IDBCursorWithValue>).result
              if (cursor) {
                cursor.delete()
                cursor.continue()
              }
            }
          }
        }

        getReq.onerror = () => {
          try {
            tx.abort()
          } catch {}
          reject(getReq.error || new Error(`[markTransactionSynced] Failed to read transaction: ${clientIntakeUuid}`))
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  // ============================================================================
  // OFFLINE QUEUE MANAGEMENT
  // ============================================================================

  /**
   * Queue a transaction in offline_queue individually (fallback / direct queueing).
   */
  public async queueOfflineTransaction(txn: CollectionTransaction): Promise<OfflineQueueItem> {
    await this.init()
    const uuid = txn.clientIntakeUuid || txn.id
    const item: OfflineQueueItem = {
      eventId: `EVT-${uuid}`,
      transactionId: uuid,
      clientIntakeUuid: uuid,
      customerCode: txn.customerCode,
      customerName: txn.customerName,
      timestamp: txn.timestamp,
      retryCount: 0,
      status: 'QUEUED',
      errorReason: null,
      lastAttemptedAt: null,
      transaction: txn,
    }

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('offline_queue', 'readwrite')
        tx.oncomplete = () => resolve(item)
        tx.onerror = () => reject(tx.error || new Error('Failed to queue offline transaction'))
        tx.onabort = () => reject(tx.error || new Error('Transaction aborted while queueing'))
        tx.objectStore('offline_queue').put(item)
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Retrieve all items in the offline queue pending synchronization.
   */
  public async getOfflineQueue(): Promise<OfflineQueueItem[]> {
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('offline_queue', 'readonly')
        const store = tx.objectStore('offline_queue')
        const req = store.getAll()
        req.onsuccess = () => resolve(req.result || [])
        req.onerror = () => reject(req.error || new Error('Failed to read offline queue'))
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Returns count of records pending synchronization.
   */
  public async getPendingQueueCount(): Promise<number> {
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('offline_queue', 'readonly')
        const store = tx.objectStore('offline_queue')
        const req = store.count()
        req.onsuccess = () => resolve(req.result || 0)
        req.onerror = () => reject(req.error || new Error('Failed to count offline queue items'))
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Updates status, retry count and last error reason for an offline queue item.
   */
  public async updateQueueItemStatus(
    eventId: string,
    status: OfflineQueueItem['status'],
    errorReason: string | null = null
  ): Promise<void> {
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('offline_queue', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed to update queue item status'))
        tx.onabort = () => reject(tx.error || new Error('Transaction aborted during status update'))

        const store = tx.objectStore('offline_queue')
        const getReq = store.get(eventId)
        getReq.onsuccess = () => {
          const item = getReq.result as OfflineQueueItem | undefined
          if (item) {
            item.status = status
            item.errorReason = errorReason
            item.lastAttemptedAt = new Date().toISOString()
            if (status === 'FAILED') {
              item.retryCount = (item.retryCount || 0) + 1
            }
            store.put(item)
          }
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Removes a resolved item from the offline queue.
   */
  public async removeQueueItem(eventId: string): Promise<void> {
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('offline_queue', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed to delete item from offline queue'))
        tx.onabort = () => reject(tx.error || new Error('Delete transaction aborted'))
        tx.objectStore('offline_queue').delete(eventId)
      } catch (err) {
        reject(err)
      }
    })
  }

  // ============================================================================
  // COMPLETED TRANSACTIONS JOURNAL
  // ============================================================================

  /**
   * Store or update a completed transaction in local journal.
   */
  public async saveCompletedTransaction(txn: CollectionTransaction): Promise<void> {
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('completed_transactions', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed to save completed transaction'))
        tx.onabort = () => reject(tx.error || new Error('Save transaction aborted'))
        tx.objectStore('completed_transactions').put(txn)
      } catch (err) {
        reject(err)
      }
    })
  }

  public async saveTransaction(txn: CollectionTransaction): Promise<void> {
    return this.saveCompletedTransaction(txn)
  }

  /**
   * Get recent transactions sorted newest first.
   */
  public async getRecentTransactions(limit: number = 100): Promise<CollectionTransaction[]> {
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('completed_transactions', 'readonly')
        const store = tx.objectStore('completed_transactions')
        const req = store.getAll()
        req.onsuccess = () => {
          const list: CollectionTransaction[] = req.result || []
          list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
          resolve(list.slice(0, limit))
        }
        req.onerror = () => reject(req.error || new Error('Failed to load completed transactions'))
      } catch (err) {
        reject(err)
      }
    })
  }

  public async getTransactions(): Promise<CollectionTransaction[]> {
    return this.getRecentTransactions()
  }

  public async getTransactionById(id: string): Promise<CollectionTransaction | null> {
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('completed_transactions', 'readonly')
        const req = tx.objectStore('completed_transactions').get(id)
        req.onsuccess = () => resolve(req.result || null)
        req.onerror = () => reject(req.error || new Error('Failed to get transaction by id'))
      } catch (err) {
        reject(err)
      }
    })
  }

  // ============================================================================
  // ACTIVE SHIFT SESSION PERSISTENCE & HYDRATION
  // ============================================================================

  /**
   * Persists active session details into IndexedDB.
   */
  public async saveActiveSession(session: ActiveCollectionSession): Promise<void> {
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('active_session', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed to save active session'))
        tx.onabort = () => reject(tx.error || new Error('Active session save aborted'))
        tx.objectStore('active_session').put(session)
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Retrieves active collection session from local IndexedDB cache.
   * Enables immediate hydration on offline boot or browser reload.
   * Strictly enforces:
   * 1. Mandatory tenant isolation (dairyId required; missing tenant NEVER acts as a wildcard).
   * 2. Collection center isolation (centerId match if provided; fails closed if absent without explicit dairy-wide scope).
   * 3. Counter/device isolation (deviceId match if provided).
   * 4. Session status must be OPEN and not closedAt.
   * 5. Authoritative Business Date validity: session date must match the current business date calculated
   *    in the dairy's configured IANA timezone (or options.timezone). Stale sessions from previous business dates
   *    or sessions missing business date are rejected. Broad multi-timezone acceptance sets are prohibited.
   */
  public async getActiveSession(
    dairyId?: string,
    centerId?: string,
    deviceId?: string,
    options?: {
      isDairyWideAuthorized?: boolean
      timezone?: string
      currentDate?: string
      shiftBounds?: ShiftScheduleBoundaries
    }
  ): Promise<ActiveCollectionSession | null> {
    if (!dairyId || !dairyId.trim()) {
      // Missing tenant context must NEVER act as a wildcard
      return null
    }
    await this.init()
    const targetDairy = dairyId.trim().toLowerCase()
    const targetCenter = centerId && centerId.trim() ? centerId.trim().toLowerCase() : null
    const targetDevice = deviceId && deviceId.trim() ? deviceId.trim().toLowerCase() : null
    const isDairyWide = Boolean(options?.isDairyWideAuthorized)

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('active_session', 'readonly')
        const store = tx.objectStore('active_session')
        const req = store.getAll()
        req.onsuccess = () => {
          let sessions: ActiveCollectionSession[] = req.result || []

          // 1. Filter by mandatory dairy tenant
          sessions = sessions.filter(
            (s) => s.dairyId && s.dairyId.trim().toLowerCase() === targetDairy
          )

          // 2. Filter by center if specified, or fail closed if centre-restricted
          if (targetCenter) {
            sessions = sessions.filter(
              (s) => s.centerId && s.centerId.trim().toLowerCase() === targetCenter
            )
          } else if (!isDairyWide) {
            // Missing center on centre-restricted station fails closed
            sessions = sessions.filter((s) => !s.centerId)
          }

          // 3. Filter by device if specified
          if (targetDevice) {
            sessions = sessions.filter(
              (s) => s.deviceId && s.deviceId.trim().toLowerCase() === targetDevice
            )
          }

          // 4. Filter for currently OPEN sessions only
          let openSessions = sessions.filter((s) => s.status === 'OPEN' && !s.closedAt)

          // 5. Enforce Authoritative Business Date Validity using Dairy Configured Timezone
          // Reject stale sessions, missing dates, or previous business dates.
          openSessions = openSessions.filter((s) => {
            const sessionDate = s.businessDate || s.date
            if (!sessionDate || !sessionDate.trim()) {
              console.warn(`[getActiveSession] Rejecting session (${s.sessionCode}) missing business date.`)
              return false
            }

            // Determine authoritative timezone (priority: options.timezone -> session.timezone)
            // Stale, missing, or invalid timezones fail closed - no silent fallback to browser/UTC
            const targetTimezone = options?.timezone || s.timezone
            if (!targetTimezone || !targetTimezone.trim()) {
              console.warn(`[getActiveSession] Rejecting session (${s.sessionCode}) due to missing authoritative timezone.`)
              return false
            }

            // Compute authoritative current date in that configured timezone
            let authoritativeToday: string
            if (options?.currentDate) {
              authoritativeToday = options.currentDate
            } else {
              try {
                authoritativeToday = new Intl.DateTimeFormat('en-CA', { timeZone: targetTimezone }).format(new Date())
              } catch {
                console.warn(`[getActiveSession] Rejecting session (${s.sessionCode}) due to unresolvable/invalid timezone: ${targetTimezone}`)
                return false
              }
            }

            if (sessionDate.trim() !== authoritativeToday.trim()) {
              console.warn(
                `[getActiveSession] Rejecting stale cached session (${s.sessionCode}) from past business date: ${sessionDate} vs authoritative: ${authoritativeToday} (${targetTimezone})`
              )
              return false
            }

            const activeWindowShift = resolveShiftInTimeZone(new Date(), targetTimezone, options?.shiftBounds)
            if (!activeWindowShift || s.shift !== activeWindowShift) {
              console.warn(
                `[getActiveSession] Rejecting cached session (${s.sessionCode} ${s.shift}) outside active window (${activeWindowShift || 'CLOSED'}) in ${targetTimezone}`
              )
              return false
            }
            return true
          })

          if (openSessions.length === 0) {
            resolve(null)
            return
          }

          // Sort latest opened first
          openSessions.sort((a, b) => new Date(b.openedAt).getTime() - new Date(a.openedAt).getTime())
          resolve(openSessions[0])
        }
        req.onerror = () => reject(req.error || new Error('Failed to load cached active session'))
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Clears or updates session when closed.
   */
  public async clearActiveSession(sessionId?: string, dairyId?: string, centerId?: string): Promise<void> {
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('active_session', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed to clear active session'))
        const store = tx.objectStore('active_session')
        if (sessionId) {
          store.delete(sessionId)
        } else if (dairyId && dairyId.trim()) {
          const req = store.getAll()
          req.onsuccess = () => {
            const sessions: ActiveCollectionSession[] = req.result || []
            const normalizedDairy = dairyId.trim().toLowerCase()
            const normalizedCenter = centerId && centerId.trim() ? centerId.trim().toLowerCase() : null
            for (const s of sessions) {
              const dairyMatches = s.dairyId && s.dairyId.trim().toLowerCase() === normalizedDairy
              const centerMatches = !normalizedCenter || (s.centerId && s.centerId.trim().toLowerCase() === normalizedCenter)
              if (dairyMatches && centerMatches) {
                store.delete(s.id)
              }
            }
          }
        } else {
          store.clear()
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  // ============================================================================
  // CUSTOMER DIRECTORY & RFID CACHE (TENANT & CENTER ISOLATED)
  // ============================================================================

  /**
   * Caches customer directory records in IndexedDB for offline identification.
   */
  public async saveCustomersCache(customers: CustomerIdentity[], dairyId?: string, centerId?: string): Promise<void> {
    await this.init()
    if (!customers || customers.length === 0) return

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('customers_cache', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed to save customers cache'))
        tx.onabort = () => reject(tx.error || new Error('Customer cache save aborted'))

        const store = tx.objectStore('customers_cache')
        for (const cust of customers) {
          if (dairyId && !cust.dairyId) {
            cust.dairyId = dairyId
          }
          if (centerId && !cust.centerId) {
            cust.centerId = centerId
          }
          store.put(cust)
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Loads cached customers from IndexedDB for a specific dairy tenant and center.
   * Enforces tenant and centre isolation — missing dairyId rejects; missing centerId fails closed
   * unless explicit dairy-wide scope is authorized.
   */
  public async getCustomersCache(
    dairyId?: string,
    centerId?: string,
    options?: { isDairyWideAuthorized?: boolean }
  ): Promise<CustomerIdentity[]> {
    if (!dairyId || !dairyId.trim()) {
      throw new Error('[getCustomersCache] Mandatory dairyId parameter is required for tenant isolation.')
    }
    await this.init()
    const targetDairy = dairyId.trim().toLowerCase()
    const targetCenter = centerId && centerId.trim() ? centerId.trim().toLowerCase() : null
    const isDairyWide = Boolean(options?.isDairyWideAuthorized)

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('customers_cache', 'readonly')
        const store = tx.objectStore('customers_cache')
        const req = store.getAll()
        req.onsuccess = () => {
          const list: CustomerIdentity[] = req.result || []
          const filtered = list.filter((c) => {
            const dairyMatch = c.dairyId && c.dairyId.trim().toLowerCase() === targetDairy
            if (!dairyMatch) return false

            if (targetCenter) {
              // Centre-restricted: only return patrons explicitly registered to this center
              return Boolean(c.centerId && c.centerId.trim().toLowerCase() === targetCenter)
            }

            if (isDairyWide) {
              return true
            }

            // Absent centre identifier fails closed: do not expose customers belonging to specific centres
            return !c.centerId
          })
          resolve(filtered)
        }
        req.onerror = () => reject(req.error || new Error('Failed to read customers cache'))
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Looks up a customer in the local cache by RFID card UID, scoped strictly to dairy tenant and center.
   * Fails closed: On a centre-restricted station, unassigned cards or cards belonging to another centre are rejected.
   */
  public async getCustomerByRfid(
    cardUid: string,
    dairyId?: string,
    centerId?: string,
    options?: { isDairyWideAuthorized?: boolean }
  ): Promise<CustomerIdentity | null> {
    if (!dairyId || !dairyId.trim()) {
      throw new Error('[getCustomerByRfid] Mandatory dairyId parameter is required for tenant isolation.')
    }
    if (!cardUid || !cardUid.trim()) return null
    await this.init()
    const normalizedUid = cardUid.trim().toUpperCase()
    const targetDairy = dairyId.trim().toLowerCase()
    const targetCenter = centerId && centerId.trim() ? centerId.trim().toLowerCase() : null
    const isDairyWide = Boolean(options?.isDairyWideAuthorized)

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('customers_cache', 'readonly')
        const store = tx.objectStore('customers_cache')
        const req = store.getAll()
        req.onsuccess = () => {
          const list: CustomerIdentity[] = req.result || []
          const normalizedLookupUid = normalizeRfidUid(normalizedUid)
          const matched = list.find((c) => {
            const cUid = c.rfidCardUid ? normalizeRfidUid(c.rfidCardUid) : ''
            const uidMatch = Boolean(cUid && cUid === normalizedLookupUid)
            const dairyMatch = c.dairyId && c.dairyId.trim().toLowerCase() === targetDairy
            if (!uidMatch || !dairyMatch) return false

            if (targetCenter) {
              // On a centre-restricted station, customer MUST be explicitly registered to this center
              return Boolean(c.centerId && c.centerId.trim().toLowerCase() === targetCenter)
            }

            if (isDairyWide) {
              return true
            }
            return !c.centerId
          })
          resolve(matched || null)
        }
        req.onerror = () => reject(req.error || new Error('RFID lookup error'))
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Looks up a customer in the local cache by customer code or farmer code, scoped strictly to dairy tenant and center.
   * Fails closed: On a centre-restricted station, unassigned customers or customers of another centre are rejected.
   */
  public async getCustomerByCode(
    code: string,
    dairyId?: string,
    centerId?: string,
    options?: { isDairyWideAuthorized?: boolean }
  ): Promise<CustomerIdentity | null> {
    if (!dairyId || !dairyId.trim()) {
      throw new Error('[getCustomerByCode] Mandatory dairyId parameter is required for tenant isolation.')
    }
    if (!code || !code.trim()) return null
    await this.init()
    const targetCode = code.trim().toLowerCase()
    const targetDairy = dairyId.trim().toLowerCase()
    const targetCenter = centerId && centerId.trim() ? centerId.trim().toLowerCase() : null
    const isDairyWide = Boolean(options?.isDairyWideAuthorized)

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('customers_cache', 'readonly')
        const store = tx.objectStore('customers_cache')
        const req = store.getAll()
        req.onsuccess = () => {
          const list: CustomerIdentity[] = req.result || []
          const found = list.find((c) => {
            const codeMatch =
              c.customerCode?.trim().toLowerCase() === targetCode ||
              c.farmerCode?.trim().toLowerCase() === targetCode ||
              c.id === code
            const dairyMatch = c.dairyId && c.dairyId.trim().toLowerCase() === targetDairy
            if (!codeMatch || !dairyMatch) return false

            if (targetCenter) {
              return Boolean(c.centerId && c.centerId.trim().toLowerCase() === targetCenter)
            }

            if (isDairyWide) {
              return true
            }
            return !c.centerId
          })
          resolve(found || null)
        }
        req.onerror = () => reject(req.error || new Error('Failed to find customer by code'))
      } catch (err) {
        reject(err)
      }
    })
  }

  // ============================================================================
  // RATE CHARTS CACHE (TENANT ISOLATED & EXPIRATION CHECKED)
  // ============================================================================

  /**
   * Generates a collision-safe rate chart cache key based on authoritative DTO fields.
   * Format: rc_<tenantId>_<explicitScope>_<centerId-or-explicit-org-scope>_<chartId>_<versionNumber>_<versionId>
   * Strictly enforces explicit discriminated scope ('ORGANIZATION_WIDE' vs 'CENTER_SPECIFIC').
   * Missing centerId must NEVER automatically become organization-wide. Incomplete/invalid scope fails closed.
   */
  public static buildRateChartCacheKey(params: {
    dairyId: string
    milkCategory: MilkCategory
    centerScope?: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC' | string
    centerId?: string | null
    chartId?: string | null
    versionId?: string | null
    versionNumber?: number | null
  }): string {
    const d = (params.dairyId || '').trim().toLowerCase()
    if (!d) {
      throw new Error('[buildRateChartCacheKey] Mandatory dairyId parameter is required for tenant isolation.')
    }
    if (!params.milkCategory) {
      throw new Error('[buildRateChartCacheKey] Mandatory milkCategory parameter is required.')
    }
    const chart = (params.chartId || 'default_chart').trim().toLowerCase()
    const vNum = params.versionNumber ?? 1
    const ver = params.versionId && params.versionId.trim()
      ? params.versionId.trim().toLowerCase()
      : `v${vNum}`

    // Strict explicit discriminated scope resolution: FAIL CLOSED
    let explicitScope: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC'
    let scopeTarget: string

    if (params.centerScope === 'ORGANIZATION_WIDE') {
      if (params.centerId && params.centerId.trim()) {
        throw new Error(
          `[buildRateChartCacheKey] ORGANIZATION_WIDE rate chart scope must not contain a centerId (${params.centerId}).`
        )
      }
      explicitScope = 'ORGANIZATION_WIDE'
      scopeTarget = 'org_wide'
    } else if (params.centerScope === 'CENTER_SPECIFIC' && params.centerId && params.centerId.trim()) {
      explicitScope = 'CENTER_SPECIFIC'
      scopeTarget = params.centerId.trim().toLowerCase()
    } else {
      // Missing/invalid scope or missing centerId without explicit ORGANIZATION_WIDE declaration: FAIL CLOSED!
      throw new Error(
        `[buildRateChartCacheKey] Invalid or incomplete rate chart scope. centerScope=${params.centerScope}, centerId=${params.centerId}. Missing centerId must never automatically become organization-wide scope.`
      )
    }

    return `rc_${d}_${explicitScope}_${scopeTarget}_${chart}_${vNum}_${ver}`
  }

  /**
   * Caches an active rate chart for a milk category and dairy.
   * Automatically validates explicit discriminated scope and ensures collision-safe primary key.
   * Fails closed if scope is ambiguous or missing centerId without ORGANIZATION_WIDE declaration.
   */
  public async saveRateChart(chart: RateChartCacheItem): Promise<void> {
    if (!chart.dairyId || !chart.dairyId.trim() || !chart.milkCategory) {
      throw new Error('[saveRateChart] Chart must contain valid dairyId and milkCategory.')
    }

    // Explicit discriminated scope validation: FAIL CLOSED
    if (chart.centerScope === 'ORGANIZATION_WIDE') {
      if (chart.centerId && chart.centerId.trim()) {
        throw new Error(
          `[saveRateChart] Invalid rate chart scope: ORGANIZATION_WIDE chart cannot specify centerId (${chart.centerId}).`
        )
      }
      chart.centerId = null
      chart.isOrganizationWide = true
    } else if (chart.centerScope === 'CENTER_SPECIFIC' && chart.centerId && chart.centerId.trim()) {
      chart.centerId = chart.centerId.trim()
      chart.isOrganizationWide = false
    } else {
      throw new Error(
        `[saveRateChart] Invalid or incomplete rate chart scope. Missing centerId must never automatically become organization-wide scope. centerScope=${chart.centerScope}, centerId=${chart.centerId}`
      )
    }

    // Ensure collision-safe key if not explicitly set
    if (!chart.id) {
      chart.id = LocalCollectionDB.buildRateChartCacheKey({
        dairyId: chart.dairyId,
        milkCategory: chart.milkCategory,
        centerScope: chart.centerScope,
        centerId: chart.centerId,
        chartId: chart.chartId,
        versionId: chart.versionId,
        versionNumber: chart.versionNumber || chart.version,
      })
    }
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('rate_charts_cache', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed to save rate chart cache'))
        tx.objectStore('rate_charts_cache').put(chart)
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Retrieves active rate chart from cache for milk category, dairy and optional center.
   * Strictly enforces tenant isolation and filters out expired charts.
   * Priority: Center-specific chart first, then organization-wide chart.
   * FAILS CLOSED: If neither center-specific nor organization-wide chart exists,
   * returns null. NEVER falls back to another centre's rate chart.
   */
  public async getRateChart(
    dairyId: string,
    milkCategory: MilkCategory,
    centerId?: string
  ): Promise<RateChartCacheItem | null> {
    if (!dairyId || !dairyId.trim()) {
      throw new Error('[getRateChart] Mandatory dairyId parameter is required for tenant isolation.')
    }
    await this.init()
    const targetDairy = dairyId.trim().toLowerCase()
    const targetCenter = centerId && centerId.trim() ? centerId.trim().toLowerCase() : null
    const todayStr = formatDateInTimeZone(new Date(), DEFAULT_DAIRY_TIMEZONE)

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('rate_charts_cache', 'readonly')
        const store = tx.objectStore('rate_charts_cache')
        const req = store.getAll()
        req.onsuccess = () => {
          const charts: RateChartCacheItem[] = req.result || []
          const matching = charts.filter((c) => {
            if (!c.dairyId || c.dairyId.trim().toLowerCase() !== targetDairy) {
              return false
            }
            if (c.milkCategory !== milkCategory) {
              return false
            }
            const eligibility = evaluateRateChartEligibility(c, {
              milkCategory,
              referenceDate: todayStr,
            })
            return eligibility.isEligible
          })

          if (matching.length === 0) {
            resolve(null)
            return
          }

          // Strict explicit discriminated scope resolution (Prompt 5.2):
          // RULE: Missing centerId must NEVER automatically become organization-wide scope.
          // An organization-wide chart MUST explicitly declare centerScope === 'ORGANIZATION_WIDE' (without a centerId).
          // A centre-specific chart MUST explicitly declare centerScope === 'CENTER_SPECIFIC' and contain a valid centerId.
          const isExplicitOrgWide = (c: RateChartCacheItem) =>
            c.centerScope === 'ORGANIZATION_WIDE' && (!c.centerId || !c.centerId.trim())
          const isCenterSpecific = (c: RateChartCacheItem) =>
            c.centerScope === 'CENTER_SPECIFIC' && Boolean(c.centerId && c.centerId.trim())

          // If centerId specified, look for center-specific chart first
          if (targetCenter) {
            const centerSpecific = matching.filter(
              (c) => isCenterSpecific(c) && c.centerId!.trim().toLowerCase() === targetCenter
            )
            if (centerSpecific.length > 0) {
              centerSpecific.sort((a, b) => (b.versionNumber || b.version || 0) - (a.versionNumber || a.version || 0))
              resolve(centerSpecific[0])
              return
            }

            // Fallback to dairy-wide chart ONLY if explicitly declared as ORGANIZATION_WIDE
            // RULE: Never fall back to another centre's chart, or an organization-wide chart
            // unless the DTO/item explicitly declares that chart as organization-wide.
            const orgWide = matching.filter((c) => isExplicitOrgWide(c))
            if (orgWide.length > 0) {
              orgWide.sort((a, b) => (b.versionNumber || b.version || 0) - (a.versionNumber || a.version || 0))
              resolve(orgWide[0])
              return
            }

            // Fail closed: exact centre scope could not be resolved
            resolve(null)
            return
          }

          // If NO centerId specified, caller is querying dairy's default/organization-wide chart directly
          const directOrgCharts = matching.filter((c) => isExplicitOrgWide(c))
          if (directOrgCharts.length > 0) {
            directOrgCharts.sort((a, b) => (b.versionNumber || b.version || 0) - (a.versionNumber || a.version || 0))
            resolve(directOrgCharts[0])
            return
          }

          // Fail closed
          resolve(null)
        }
        req.onerror = () => reject(req.error || new Error('Failed to load rate chart from cache'))
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Marks previously cached active rate charts in the synced dairy/center scope that are no longer
   * returned by /api/v1/rates/sync as isActive = false, while retaining their records so pending
   * offline transactions referencing historical versions still resolve via getRateChartByVersion.
   */
  public async markInactiveStaleRateCharts(
    dairyId: string,
    activeChartIds: Set<string>,
    centerId?: string | null
  ): Promise<void> {
    if (!dairyId || !dairyId.trim() || typeof indexedDB === 'undefined') return
    await this.init()
    const targetDairy = dairyId.trim().toLowerCase()
    const targetCenter = centerId && centerId.trim() ? centerId.trim().toLowerCase() : null

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('rate_charts_cache', 'readwrite')
        const store = tx.objectStore('rate_charts_cache')
        const req = store.getAll()
        req.onsuccess = () => {
          const charts: RateChartCacheItem[] = req.result || []
          const nowIso = new Date().toISOString()
          for (const chart of charts) {
            if (!chart.dairyId || chart.dairyId.trim().toLowerCase() !== targetDairy) continue
            const chartCenter = chart.centerId && chart.centerId.trim() ? chart.centerId.trim().toLowerCase() : null
            const inSyncedScope =
              chartCenter === null || (targetCenter !== null && chartCenter === targetCenter)
            if (!inSyncedScope) continue
            const isCurrentlyActive = activeChartIds.has(chart.id)
            if (!isCurrentlyActive && chart.isActive !== false) {
              store.put({
                ...chart,
                isActive: false,
                status: 'SUPERSEDED',
                updatedAt: nowIso,
              })
            }
          }
        }
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed updating stale rate charts'))
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Retrieves an exact historical rate chart version for pending transaction reconciliation.
   * Matches by versionId, versionNumber, or version while preserving strict tenant and center scope.
   */
  public async getRateChartByVersion(
    dairyId: string,
    milkCategory: MilkCategory,
    versionOrId: number | string,
    centerId?: string | null,
    chartId?: string | null
  ): Promise<RateChartCacheItem | null> {
    if (!dairyId || !dairyId.trim()) {
      throw new Error('[getRateChartByVersion] Mandatory dairyId parameter is required for tenant isolation.')
    }
    await this.init()
    if (versionOrId === undefined || versionOrId === null || String(versionOrId).trim() === '') {
      return null
    }

    const targetDairy = dairyId.trim().toLowerCase()
    const targetCenter = centerId && centerId.trim() ? centerId.trim().toLowerCase() : null
    const targetChartId = chartId && chartId.trim() ? chartId.trim().toLowerCase() : null
    const isNum = typeof versionOrId === 'number' || !isNaN(Number(versionOrId))
    const versionNum = isNum ? Number(versionOrId) : null
    const versionStr = String(versionOrId).trim().toLowerCase()

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('rate_charts_cache', 'readonly')
        const store = tx.objectStore('rate_charts_cache')
        const req = store.getAll()
        req.onsuccess = () => {
          const charts: RateChartCacheItem[] = req.result || []
          const matching = charts.filter((c) => {
            if (!c.dairyId || c.dairyId.trim().toLowerCase() !== targetDairy) return false
            if (c.milkCategory !== milkCategory) return false

            if (targetChartId && (!c.chartId || c.chartId.trim().toLowerCase() !== targetChartId)) {
              return false
            }

            const matchVerId = c.versionId && c.versionId.trim().toLowerCase() === versionStr
            const matchVerNum =
              versionNum !== null &&
              ((c.versionNumber !== undefined && c.versionNumber === versionNum) ||
                c.version === versionNum)
            return matchVerId || matchVerNum
          })

          if (matching.length === 0) {
            resolve(null)
            return
          }

          // Strict explicit discriminated scope resolution (Prompt 5.2):
          const isExplicitOrgWide = (c: RateChartCacheItem) =>
            c.centerScope === 'ORGANIZATION_WIDE' && (!c.centerId || !c.centerId.trim())
          const isCenterSpecific = (c: RateChartCacheItem) =>
            c.centerScope === 'CENTER_SPECIFIC' && Boolean(c.centerId && c.centerId.trim())

          // If centerId specified, look for center-specific version first
          if (targetCenter) {
            const centerSpecific = matching.filter(
              (c) => isCenterSpecific(c) && c.centerId!.trim().toLowerCase() === targetCenter
            )
            if (centerSpecific.length > 0) {
              resolve(centerSpecific[0])
              return
            }

            // Fallback to org-wide version ONLY if explicitly declared as ORGANIZATION_WIDE
            // RULE: If exact historical chart version and centre scope cannot be resolved, fail closed.
            // Never fall back to latest chart, another centre's chart, or an org-wide chart unless explicitly declared.
            const orgWide = matching.filter((c) => isExplicitOrgWide(c))
            if (orgWide.length > 0) {
              resolve(orgWide[0])
              return
            }

            // Fail closed: exact historical version and centre scope could not be resolved
            resolve(null)
            return
          }

          // If NO centerId specified, resolve matching organization-wide chart directly
          const directOrgCharts = matching.filter((c) => isExplicitOrgWide(c))
          if (directOrgCharts.length > 0) {
            resolve(directOrgCharts[0])
            return
          }

          resolve(null)
        }
        req.onerror = () => reject(req.error || new Error('Failed to load historical rate chart by version'))
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Retrieves all non-expired rate charts cached for a dairy.
   */
  public async getRateCharts(dairyId: string): Promise<RateChartCacheItem[]> {
    if (!dairyId || !dairyId.trim()) {
      throw new Error('[getRateCharts] Mandatory dairyId parameter is required for tenant isolation.')
    }
    await this.init()
    const targetDairy = dairyId.trim().toLowerCase()
    const todayStr = formatDateInTimeZone(new Date(), DEFAULT_DAIRY_TIMEZONE)

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('rate_charts_cache', 'readonly')
        const store = tx.objectStore('rate_charts_cache')
        const req = store.getAll()
        req.onsuccess = () => {
          const charts: RateChartCacheItem[] = req.result || []
          const matching = charts.filter(
            (c) =>
              c.dairyId &&
              c.dairyId.trim().toLowerCase() === targetDairy &&
              (!c.effectiveTo || c.effectiveTo >= todayStr)
          )
          resolve(matching)
        }
        req.onerror = () => reject(req.error || new Error('Failed to load rate charts from cache'))
      } catch (err) {
        reject(err)
      }
    })
  }

  // ============================================================================
  // SYNC METADATA
  // ============================================================================

  public async setMetadata(key: string, value: any): Promise<void> {
    await this.init()
    const item: SyncMetadataItem = {
      key,
      value,
      updatedAt: new Date().toISOString(),
    }
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('sync_metadata', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error(`Failed to set sync metadata ${key}`))
        tx.objectStore('sync_metadata').put(item)
      } catch (err) {
        reject(err)
      }
    })
  }

  public async getMetadata<T = any>(key: string): Promise<T | null> {
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('sync_metadata', 'readonly')
        const req = tx.objectStore('sync_metadata').get(key)
        req.onsuccess = () => {
          const item = req.result as SyncMetadataItem | undefined
          resolve(item ? item.value : null)
        }
        req.onerror = () => reject(req.error || new Error(`Failed to get sync metadata ${key}`))
      } catch (err) {
        reject(err)
      }
    })
  }

  public async saveParticipationSummary(
    key: { dairyId: string; centerId?: string | null; businessDate: string; shift: string },
    summary: CustomerParticipationSummaryDTO
  ): Promise<void> {
    const storageKey = `participation_cache:${key.dairyId}:${key.centerId || 'ALL'}:${key.businessDate}:${key.shift}`
    await this.setMetadata(storageKey, {
      summary,
      cachedAt: new Date().toISOString(),
    })
  }

  public async getParticipationSummary(key: {
    dairyId: string
    centerId?: string | null
    businessDate: string
    shift: string
  }): Promise<{ summary: CustomerParticipationSummaryDTO; cachedAt: string } | null> {
    const storageKey = `participation_cache:${key.dairyId}:${key.centerId || 'ALL'}:${key.businessDate}:${key.shift}`
    return this.getMetadata<{ summary: CustomerParticipationSummaryDTO; cachedAt: string }>(storageKey)
  }

  // ============================================================================
  // ATOMIC MULTI-TAB ADVISORY LOCKING (W3C / INDEXEDDB ATOMIC CAS)
  // ============================================================================

  /**
   * Atomically acquires an advisory lock in IndexedDB in a single readwrite transaction.
   * If lock is already held by another unexpired owner, acquisition fails safely.
   * Expired locks from crashed workers are atomically recovered.
   */
  public async atomicAcquireAdvisoryLock(
    lockKey: string,
    ownerId: string,
    ttlMs: number = 45000,
    options?: { forceReclaimOnWebLock?: boolean }
  ): Promise<boolean> {
    await this.init()
    const metadataKey = `advisory_lock_${lockKey}`
    const now = Date.now()
    const forceReclaim = options?.forceReclaimOnWebLock === true

    return new Promise((resolve, reject) => {
      try {
        let acquired = false
        let abortReason: Error | null = null
        const tx = this.getTransaction('sync_metadata', 'readwrite')

        tx.oncomplete = () => resolve(acquired)
        tx.onerror = () => reject(abortReason || tx.error || new Error(`Failed to acquire lock ${lockKey}`))
        tx.onabort = (e: any) =>
          reject(abortReason || tx.error || (e?.target as any)?.error || new Error(`Lock acquire aborted ${lockKey}`))

        const store = tx.objectStore('sync_metadata')
        const getReq = store.get(metadataKey)

        getReq.onsuccess = () => {
          const existingItem = getReq.result as SyncMetadataItem | undefined
          const existing = existingItem?.value

          if (existing && existing.ownerId && existing.ownerId !== ownerId) {
            const isUnexpired = Boolean(existing.expiresAt && existing.expiresAt > now)
            if (isUnexpired && !forceReclaim) {
              // Held by another live owner and not yet expired: fail acquisition
              acquired = false
              return
            }
            if (isUnexpired && forceReclaim) {
              console.info(`[MultiTabLock] Reclaiming orphaned advisory lock '${lockKey}' from ${existing.ownerId} after exclusive Web Lock grant`)
            } else {
              console.info(`[MultiTabLock] Atomic recovery of expired lock '${lockKey}' previously held by ${existing.ownerId}`)
            }
          }

          const lockRecord = {
            ownerId,
            lockKey,
            acquiredAt: new Date().toISOString(),
            expiresAt: now + ttlMs,
          }

          acquired = true
          store.put({
            key: metadataKey,
            value: lockRecord,
            updatedAt: new Date().toISOString(),
          })
        }

        getReq.onerror = () => {
          abortReason = getReq.error || new Error(`Failed to acquire lock ${lockKey}`)
          try {
            tx.abort()
          } catch {}
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Atomically renews (heartbeats) an active advisory lock in IndexedDB.
   * STRICT: Renews ONLY if currently owned by this exact ownerId.
   * Stale or hijacked workers cannot renew a lock owned by another worker.
   */
  public async atomicRenewAdvisoryLock(
    lockKey: string,
    ownerId: string,
    ttlMs: number = 45000
  ): Promise<boolean> {
    await this.init()
    const metadataKey = `advisory_lock_${lockKey}`
    const now = Date.now()

    return new Promise((resolve, reject) => {
      try {
        let renewed = false
        let abortReason: Error | null = null
        const tx = this.getTransaction('sync_metadata', 'readwrite')

        tx.oncomplete = () => resolve(renewed)
        tx.onerror = () => reject(abortReason || tx.error || new Error(`Failed to renew lock ${lockKey}`))
        tx.onabort = (e: any) =>
          reject(abortReason || tx.error || (e?.target as any)?.error || new Error(`Lock renew aborted ${lockKey}`))

        const store = tx.objectStore('sync_metadata')
        const getReq = store.get(metadataKey)

        getReq.onsuccess = () => {
          const existingItem = getReq.result as SyncMetadataItem | undefined
          const existing = existingItem?.value

          if (existing && existing.ownerId === ownerId) {
            renewed = true
            store.put({
              key: metadataKey,
              value: {
                ...existing,
                expiresAt: now + ttlMs,
                lastHeartbeatAt: new Date().toISOString(),
              },
              updatedAt: new Date().toISOString(),
            })
            return
          }

          renewed = false
        }

        getReq.onerror = () => {
          abortReason = getReq.error || new Error(`Failed to renew lock ${lockKey}`)
          try {
            tx.abort()
          } catch {}
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Atomically releases an advisory lock in IndexedDB.
   * STRICT: Releases ONLY if owned by current ownerId.
   * Prevents an expired worker from accidentally clearing a replacement lock acquired by a newer worker.
   */
  public async atomicReleaseAdvisoryLock(
    lockKey: string,
    ownerId: string
  ): Promise<boolean> {
    await this.init()
    const metadataKey = `advisory_lock_${lockKey}`

    return new Promise((resolve, reject) => {
      try {
        let released = false
        let abortReason: Error | null = null
        const tx = this.getTransaction('sync_metadata', 'readwrite')

        tx.oncomplete = () => resolve(released)
        tx.onerror = () => reject(abortReason || tx.error || new Error(`Failed to release lock ${lockKey}`))
        tx.onabort = (e: any) =>
          reject(abortReason || tx.error || (e?.target as any)?.error || new Error(`Lock release aborted ${lockKey}`))

        const store = tx.objectStore('sync_metadata')
        const getReq = store.get(metadataKey)

        getReq.onsuccess = () => {
          const existingItem = getReq.result as SyncMetadataItem | undefined
          const existing = existingItem?.value

          if (existing && existing.ownerId === ownerId) {
            released = true
            store.put({
              key: metadataKey,
              value: {
                ownerId: null,
                lockKey,
                acquiredAt: null,
                expiresAt: 0,
              },
              updatedAt: new Date().toISOString(),
            })
            return
          }

          released = false
        }

        getReq.onerror = () => {
          abortReason = getReq.error || new Error(`Failed to release lock ${lockKey}`)
          try {
            tx.abort()
          } catch {}
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  // ============================================================================
  // HOUSEKEEPING & RETENTION (ZERO DATA LOSS FOR PENDING ENTRIES)
  // ============================================================================

  /**
   * Purges old SYNCED transactions that have already been acknowledged by PostgreSQL
   * and exceed the retention window (default 30 days).
   *
   * STRICT SAFETY INVARIANTS:
   * - NEVER deletes any record where syncStatus !== 'SYNCED_CLOUD'.
   * - NEVER touches offline_queue.
   * - Returns number of purged archived records.
   */
  public async cleanupSyncedTransactions(retentionDays: number = 30): Promise<number> {
    if (!Number.isFinite(retentionDays) || retentionDays < 0) return 0
    await this.init()
    const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('completed_transactions', 'readwrite')
        let purgedCount = 0

        tx.oncomplete = () => resolve(purgedCount)
        tx.onerror = () => reject(tx.error || new Error('Failed to run synced transaction cleanup'))

        const store = tx.objectStore('completed_transactions')
        const req = store.openCursor()

        req.onsuccess = (e) => {
          const cursor = (e.target as IDBRequest<IDBCursorWithValue>).result
          if (cursor) {
            const txn = cursor.value as CollectionTransaction
            const txnTimeMs = txn.timestamp ? Date.parse(txn.timestamp) : NaN
            // ONLY purge if strictly confirmed SYNCED_CLOUD AND valid timestamp older than retention window
            // Never purge PENDING*, RETRYABLE, SYNCING, REJECTED, MANUAL_REVIEW, AUTH_REQUIRED, or DEVICE_BLOCKED
            if (txn.syncStatus === 'SYNCED_CLOUD' && Number.isFinite(txnTimeMs) && txnTimeMs < cutoffMs) {
              cursor.delete()
              purgedCount++
            }
            cursor.continue()
          }
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  // ============================================================================
  // PROMPT 5: AUTOMATIC SYNC RECONCILIATION & QUEUE STATE MACHINE METHODS
  // ============================================================================

  /**
   * Updates a locally committed transaction upon server rejection (or manual review flag).
   * - Marks completed_transactions row as 'REJECTED' or 'MANUAL_REVIEW' with error code and message.
   * - Updates offline_queue row with rejection status, error details, and timestamp.
   * - NEVER deletes the item; retains it strictly for administrator audit and investigation.
   */
  public async markTransactionRejected(
    clientIntakeUuid: string,
    rejectionData: {
      errorCode?: string | null
      errorMessage?: string | null
      status?: 'REJECTED' | 'MANUAL_REVIEW' | 'DEVICE_BLOCKED'
      rejectionTimestamp?: string
      retryCount?: number
    }
  ): Promise<void> {
    await this.init()

    return new Promise((resolve, reject) => {
      try {
        let abortReason: Error | null = null
        const tx = this.getTransaction(['completed_transactions', 'offline_queue'], 'readwrite')

        tx.oncomplete = () => resolve()
        tx.onerror = () =>
          reject(abortReason || tx.error || new Error('Failed to record rejection in IndexedDB'))
        tx.onabort = (e: any) =>
          reject(
            abortReason ||
              tx.error ||
              (e?.target as any)?.error ||
              new Error('Rejection transaction aborted')
          )

        const completedStore = tx.objectStore('completed_transactions')
        const queueStore = tx.objectStore('offline_queue')
        const targetStatus = rejectionData.status || 'REJECTED'
        const nowIso = new Date().toISOString()

        const getReq = completedStore.get(clientIntakeUuid)
        getReq.onsuccess = () => {
          const existing = getReq.result as CollectionTransaction | undefined
          if (existing) {
            existing.syncStatus = targetStatus
            existing.syncErrorCode = rejectionData.errorCode || null
            existing.syncErrorMessage = rejectionData.errorMessage || null
            completedStore.put(existing)
          }

          // Update offline_queue item
          const qReq = queueStore.get(`EVT-${clientIntakeUuid}`)
          qReq.onsuccess = () => {
            let item = qReq.result as OfflineQueueItem | undefined
            const applyRejection = (targetItem: OfflineQueueItem) => {
              targetItem.status = targetStatus as any
              targetItem.syncQueueStatus = targetStatus as any
              targetItem.errorCode = rejectionData.errorCode || null
              targetItem.errorReason = rejectionData.errorMessage || null
              targetItem.lastError = rejectionData.errorMessage || null
              targetItem.rejectionTimestamp = rejectionData.rejectionTimestamp || nowIso
              targetItem.lastAttemptedAt = nowIso
              targetItem.lastAttemptAt = nowIso
              targetItem.nextRetryAt = null
              targetItem.nextAttemptAt = null
              if (typeof rejectionData.retryCount === 'number' && Number.isFinite(rejectionData.retryCount)) {
                targetItem.retryCount = rejectionData.retryCount
              }
              queueStore.put(targetItem)
            }

            if (!item) {
              const altReq = queueStore.get(clientIntakeUuid)
              altReq.onsuccess = () => {
                item = altReq.result as OfflineQueueItem | undefined
                if (item) applyRejection(item)
              }
            } else {
              applyRejection(item)
            }
          }
        }

        getReq.onerror = () => {
          try {
            tx.abort()
          } catch {}
          reject(getReq.error || new Error(`Failed to read transaction: ${clientIntakeUuid}`))
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  private async markTransactionPausedForAuth(
    clientIntakeUuid: string,
    targetStatus: 'AUTH_REQUIRED' | 'DEVICE_AUTH_REQUIRED',
    authData: {
      errorReason: string
      errorCode?: string | null
    }
  ): Promise<void> {
    await this.init()

    return new Promise((resolve, reject) => {
      try {
        let abortReason: Error | null = null
        const tx = this.getTransaction(['completed_transactions', 'offline_queue'], 'readwrite')

        tx.oncomplete = () => resolve()
        tx.onerror = () =>
          reject(abortReason || tx.error || new Error(`Failed to mark transaction ${targetStatus}`))
        tx.onabort = (e: any) =>
          reject(
            abortReason ||
              tx.error ||
              (e?.target as any)?.error ||
              new Error(`${targetStatus} status update aborted`)
          )

        const completedStore = tx.objectStore('completed_transactions')
        const queueStore = tx.objectStore('offline_queue')
        const nowIso = new Date().toISOString()
        const resolvedCode = authData.errorCode || targetStatus

        const getReq = completedStore.get(clientIntakeUuid)
        getReq.onsuccess = () => {
          const existing = getReq.result as CollectionTransaction | undefined
          if (existing && existing.syncStatus !== 'SYNCED_CLOUD') {
            existing.syncStatus = targetStatus
            existing.syncErrorCode = resolvedCode
            existing.syncErrorMessage = authData.errorReason
            completedStore.put(existing)
          }

          const qReq = queueStore.get(`EVT-${clientIntakeUuid}`)
          qReq.onsuccess = () => {
            let item = qReq.result as OfflineQueueItem | undefined
            const applyAuthPause = (targetItem: OfflineQueueItem) => {
              targetItem.status = targetStatus
              targetItem.syncQueueStatus = targetStatus
              targetItem.errorCode = resolvedCode
              targetItem.errorReason = authData.errorReason
              targetItem.lastError = authData.errorReason
              targetItem.lastAttemptedAt = nowIso
              targetItem.lastAttemptAt = nowIso
              queueStore.put(targetItem)
            }

            if (!item) {
              const altReq = queueStore.get(clientIntakeUuid)
              altReq.onsuccess = () => {
                item = altReq.result as OfflineQueueItem | undefined
                if (item) applyAuthPause(item)
              }
            } else {
              applyAuthPause(item)
            }
          }
        }

        getReq.onerror = () => {
          abortReason = getReq.error || new Error(`Failed to read transaction: ${clientIntakeUuid}`)
          try {
            tx.abort()
          } catch {}
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Pauses a queued transaction due to HTTP 401 authentication expiration.
   * Preserves all retry metadata (retryCount, nextAttemptAt, lastError) without incrementing retryCount,
   * and excludes the item from automatic sync attempts until re-authentication.
   */
  public async markTransactionAuthRequired(
    clientIntakeUuid: string,
    authData: {
      errorReason: string
      errorCode?: string | null
    }
  ): Promise<void> {
    return this.markTransactionPausedForAuth(clientIntakeUuid, 'AUTH_REQUIRED', authData)
  }

  /**
   * Pauses a queued transaction due to missing or unverified station device authentication
   * (e.g. OFFLINE_DEVICE_AUTH_REQUIRED), preserving the complete transaction and original signed lease.
   */
  public async markTransactionDeviceAuthRequired(
    clientIntakeUuid: string,
    authData: {
      errorReason: string
      errorCode?: string | null
    }
  ): Promise<void> {
    return this.markTransactionPausedForAuth(clientIntakeUuid, 'DEVICE_AUTH_REQUIRED', {
      errorReason: authData.errorReason,
      errorCode: authData.errorCode || 'OFFLINE_DEVICE_AUTH_REQUIRED',
    })
  }

  /**
   * Narrow, idempotent recovery for transactions rejected or paused specifically with
   * OFFLINE_DEVICE_AUTH_REQUIRED after a valid station-bound login.
   * Updates both offline_queue and completed_transactions atomically while preserving
   * original UUIDs, idempotency keys, signed offline leases, measurements, and financials.
   */
  public async resumeDeviceAuthRejectedTransactions(params: {
    dairyId: string
    verifiedDeviceId: string
  }): Promise<number> {
    const cleanDairyId = (params?.dairyId || '').trim().toLowerCase()
    const cleanDeviceId = (params?.verifiedDeviceId || '').trim()
    if (!cleanDairyId || !cleanDeviceId) {
      return 0
    }

    await this.init()

    const decodeLeasePayloadUnsafe = (
      token: string
    ): { organizationId?: string; deviceIdentifier?: string; sessionId?: string } | null => {
      try {
        const parts = token.trim().split('.')
        if (parts.length !== 3 || !parts[1]) return null
        const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
        const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
        const parsed = JSON.parse(atob(padded))
        return parsed && typeof parsed === 'object' ? parsed : null
      } catch {
        return null
      }
    }

    return new Promise((resolve, reject) => {
      try {
        let resumedCount = 0
        const tx = this.getTransaction(
          ['completed_transactions', 'offline_queue', 'sync_metadata', 'pending_customer_registrations'],
          'readwrite'
        )

        tx.oncomplete = () => resolve(resumedCount)
        tx.onerror = () =>
          reject(tx.error || new Error('Failed to recover OFFLINE_DEVICE_AUTH_REQUIRED entries'))
        tx.onabort = () =>
          reject(tx.error || new Error('Device auth recovery transaction aborted'))

        const completedStore = tx.objectStore('completed_transactions')
        const queueStore = tx.objectStore('offline_queue')
        const metaStore = tx.objectStore('sync_metadata')
        const provStore = tx.objectStore('pending_customer_registrations')

        const qReq = queueStore.getAll()
        const cReq = completedStore.getAll()
        const mReq = metaStore.getAll()
        const pReq = provStore.getAll()

        let queueItems: OfflineQueueItem[] | null = null
        let completedTxns: CollectionTransaction[] | null = null
        let metaItems: SyncMetadataItem[] | null = null
        let provItems: ProvisionalCustomerLocalRecord[] | null = null

        const tryProcess = () => {
          if (!queueItems || !completedTxns || !metaItems || !provItems) return

          const completedMap = new Map<string, CollectionTransaction>()
          for (const ct of completedTxns) {
            if (ct.id) completedMap.set(ct.id, ct)
            if (ct.clientIntakeUuid) completedMap.set(ct.clientIntakeUuid, ct)
          }

          const metaMap = new Map<string, any>()
          for (const m of metaItems) {
            metaMap.set(m.key, m.value)
          }

          const unresolvedProvisionalIds = new Set<string>()
          for (const p of provItems) {
            if (
              p.reconciliationStatus !== 'CREATED_NEW' &&
              p.reconciliationStatus !== 'RECONCILED_EXISTING'
            ) {
              unresolvedProvisionalIds.add(p.provisionalClientUuid)
            }
          }

          const nowIso = new Date().toISOString()

          for (const item of queueItems) {
            const st = item.syncQueueStatus || item.status
            // Only inspect records rejected or paused for device auth (never requeue SYNCED, DEVICE_BLOCKED, MANUAL_REVIEW, etc.)
            if (st !== 'REJECTED' && st !== 'DEVICE_AUTH_REQUIRED') {
              continue
            }

            const uuid = item.clientIntakeUuid || item.transactionId || item.transaction?.id
            const completedTxn = uuid ? completedMap.get(uuid) : undefined
            const txn = item.transaction || completedTxn
            if (!uuid || !txn) {
              continue
            }

            // 1. Error code must be exactly OFFLINE_DEVICE_AUTH_REQUIRED
            if (item.errorCode !== 'OFFLINE_DEVICE_AUTH_REQUIRED') {
              continue
            }
            if (completedTxn?.syncErrorCode && completedTxn.syncErrorCode !== 'OFFLINE_DEVICE_AUTH_REQUIRED') {
              continue
            }

            // 8. Must not already be SYNCED_CLOUD
            if (completedTxn?.syncStatus === 'SYNCED_CLOUD' || txn.syncStatus === 'SYNCED_CLOUD') {
              continue
            }

            // 2. Organization ID must match authenticated dairy
            if (!txn.dairyId || txn.dairyId.trim().toLowerCase() !== cleanDairyId) {
              continue
            }

            // 3. Original transaction deviceId must match server-verified station identity
            if (!txn.deviceId || txn.deviceId.trim() !== cleanDeviceId) {
              continue
            }

            // 5. Original sessionId must exist (not synthetic offline placeholder)
            if (!txn.sessionId || !txn.sessionId.trim() || txn.sessionId.trim() === 'offline-session') {
              continue
            }

            // 6. Original centerId must exist
            if (!txn.centerId || !txn.centerId.trim()) {
              continue
            }

            // 7. Original business date and timestamp must be preserved
            if (!txn.date || !txn.date.trim() || !txn.timestamp || !txn.timestamp.trim()) {
              continue
            }

            // 9. Must not contain an unresolved provisional customer
            if (txn.isProvisionalCustomer || unresolvedProvisionalIds.has(txn.customerId)) {
              continue
            }

            // 4. Original offlineAuthorizationToken must exist and structurally bind to same dairy & device
            const storedSessionAuth = metaMap.get(`session_offline_auth_${txn.sessionId}`)
            const originalLease =
              txn.offlineAuthorizationToken?.trim() ||
              item.offlineAuthorizationToken?.trim() ||
              storedSessionAuth?.token?.trim() ||
              ''

            if (!originalLease) {
              continue
            }

            const leasePayload = decodeLeasePayloadUnsafe(originalLease)
            if (!leasePayload) {
              continue
            }
            if (
              leasePayload.organizationId &&
              leasePayload.organizationId.trim().toLowerCase() !== cleanDairyId
            ) {
              continue
            }
            if (
              leasePayload.deviceIdentifier &&
              leasePayload.deviceIdentifier.trim() !== cleanDeviceId
            ) {
              continue
            }

            // All 9 conditions verified: atomically move both stores to RETRYABLE
            // Preserve all original transaction fields, UUID, idempotencyKey, and signed lease.
            const prevErrorReason = item.errorReason || item.lastError || completedTxn?.syncErrorMessage || null
            const prevRejectionTs = item.rejectionTimestamp || null

            ;(item as any).previousRejection = {
              errorCode: 'OFFLINE_DEVICE_AUTH_REQUIRED',
              errorReason: prevErrorReason,
              rejectionTimestamp: prevRejectionTs,
              requeuedAt: nowIso,
            }
            item.status = 'RETRYABLE'
            item.syncQueueStatus = 'RETRYABLE'
            item.errorCode = null
            item.errorReason = 'Recovered from OFFLINE_DEVICE_AUTH_REQUIRED after verified station authentication'
            item.lastError = item.errorReason
            item.nextRetryAt = null
            item.nextAttemptAt = null
            queueStore.put(item)

            if (completedTxn) {
              ;(completedTxn as any).previousSyncErrorCode =
                completedTxn.syncErrorCode || 'OFFLINE_DEVICE_AUTH_REQUIRED'
              ;(completedTxn as any).previousSyncErrorMessage = prevErrorReason
              completedTxn.syncStatus = 'RETRYABLE'
              completedTxn.syncErrorCode = null
              completedTxn.syncErrorMessage = item.errorReason
              completedStore.put(completedTxn)
            }

            resumedCount++
          }
        }

        qReq.onsuccess = () => {
          queueItems = qReq.result || []
          tryProcess()
        }
        cReq.onsuccess = () => {
          completedTxns = cReq.result || []
          tryProcess()
        }
        mReq.onsuccess = () => {
          metaItems = mReq.result || []
          tryProcess()
        }
        pReq.onsuccess = () => {
          provItems = pReq.result || []
          tryProcess()
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Controlled, auditable manual recovery path for MANUAL_REVIEW or REJECTED offline records.
   * Refuses SYNCED, RESOLVED, DEVICE_BLOCKED, AUTH_REQUIRED, and DEVICE_AUTH_REQUIRED records.
   * Strictly preserves clientIntakeUuid, idempotencyKey, offlineAuthorizationToken, and measurements.
   */
  public async requeueManualReviewTransactions(params: {
    clientIntakeUuids: string[]
    requestedBy: string
    reason: string
    dairyId?: string
  }): Promise<{ requeuedCount: number; skippedIds: string[] }> {
    const cleanIds = Array.from(
      new Set((params.clientIntakeUuids || []).map((id) => String(id || '').trim()).filter(Boolean))
    )
    if (cleanIds.length === 0) {
      return { requeuedCount: 0, skippedIds: [] }
    }
    const cleanDairy = params.dairyId ? params.dairyId.trim().toLowerCase() : null
    const requestedBy = String(params.requestedBy || '').trim() || 'operator'
    const reason = String(params.reason || '').trim() || 'Manual operator recovery'

    await this.init()

    return new Promise((resolve, reject) => {
      try {
        let requeuedCount = 0
        const skippedIds: string[] = []
        const nowIso = new Date().toISOString()
        const tx = this.getTransaction(['completed_transactions', 'offline_queue'], 'readwrite')

        tx.oncomplete = () => resolve({ requeuedCount, skippedIds })
        tx.onerror = () => reject(tx.error || new Error('Failed requeuing manual review transactions'))
        tx.onabort = () => reject(tx.error || new Error('Manual recovery transaction aborted'))

        const completedStore = tx.objectStore('completed_transactions')
        const queueStore = tx.objectStore('offline_queue')

        for (const uuid of cleanIds) {
          const handleItem = (item: OfflineQueueItem | undefined) => {
            if (!item) {
              skippedIds.push(uuid)
              return
            }
            const st = item.syncQueueStatus || item.status
            if (st !== 'MANUAL_REVIEW' && st !== 'REJECTED') {
              skippedIds.push(uuid)
              return
            }
            if (
              cleanDairy &&
              (!item.transaction?.dairyId ||
                item.transaction.dairyId.trim().toLowerCase() !== cleanDairy)
            ) {
              skippedIds.push(uuid)
              return
            }

            const prevHistory = Array.isArray((item as any).manualRetryHistory)
              ? (item as any).manualRetryHistory
              : []
            ;(item as any).manualRetryHistory = [
              ...prevHistory,
              {
                requestedBy,
                requestedAt: nowIso,
                reason,
                previousStatus: st,
                previousErrorCode: item.errorCode || null,
                previousErrorReason: item.errorReason || item.lastError || null,
                previousRetryCount: item.retryCount || 0,
              },
            ]
            item.status = 'PENDING'
            item.syncQueueStatus = 'PENDING'
            item.retryCount = 0
            item.errorCode = null
            item.errorReason = null
            item.lastError = null
            item.nextRetryAt = null
            item.nextAttemptAt = null
            if (item.transaction) {
              item.transaction.syncStatus = 'PENDING_OFFLINE'
              item.transaction.syncErrorCode = null
              item.transaction.syncErrorMessage = null
            }
            queueStore.put(item)
            requeuedCount++

            const compReq = completedStore.get(uuid)
            compReq.onsuccess = () => {
              const existing = compReq.result as CollectionTransaction | undefined
              if (existing && existing.syncStatus !== 'SYNCED_CLOUD') {
                existing.syncStatus = 'PENDING_OFFLINE'
                existing.syncErrorCode = null
                existing.syncErrorMessage = null
                completedStore.put(existing)
              }
            }
          }

          const qReq = queueStore.get(`EVT-${uuid}`)
          qReq.onsuccess = () => {
            if (qReq.result) {
              handleItem(qReq.result as OfflineQueueItem)
            } else {
              const altReq = queueStore.get(uuid)
              altReq.onsuccess = () => handleItem(altReq.result as OfflineQueueItem | undefined)
            }
          }
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Resumes AUTH_REQUIRED transactions back to RETRYABLE after the operator re-authenticates,
   * preserving original UUID, idempotencyKey, offline lease, and retry metadata.
   */
  public async resumeAuthPausedTransactions(): Promise<number> {
    await this.init()

    return new Promise((resolve, reject) => {
      try {
        let resumedCount = 0
        const tx = this.getTransaction(['completed_transactions', 'offline_queue'], 'readwrite')

        tx.oncomplete = () => resolve(resumedCount)
        tx.onerror = () => reject(tx.error || new Error('Failed to resume auth-paused items'))

        const completedStore = tx.objectStore('completed_transactions')
        const queueStore = tx.objectStore('offline_queue')
        const req = queueStore.getAll()

        req.onsuccess = () => {
          const items: OfflineQueueItem[] = req.result || []
          for (const item of items) {
            if (item.syncQueueStatus === 'AUTH_REQUIRED' || item.status === 'AUTH_REQUIRED') {
              item.status = 'RETRYABLE'
              item.syncQueueStatus = 'RETRYABLE'
              queueStore.put(item)
              resumedCount++

              const uuid = item.clientIntakeUuid || item.transactionId
              if (uuid) {
                const compReq = completedStore.get(uuid)
                compReq.onsuccess = () => {
                  const txn = compReq.result as CollectionTransaction | undefined
                  if (txn && txn.syncStatus === 'AUTH_REQUIRED') {
                    txn.syncStatus = 'RETRYABLE'
                    completedStore.put(txn)
                  }
                }
              }
            }
          }
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Updates a locally committed transaction upon temporary failure:
   * - Increments retryCount on offline_queue item.
   * - Sets status to 'RETRYABLE'.
   * - Sets nextRetryAt timestamp calculated with exponential backoff & jitter.
   * - Updates completed_transactions with latest error reason.
   */
  public async markTransactionRetryable(
    clientIntakeUuid: string,
    retryData: {
      errorReason: string
      errorCode?: string | null
      nextRetryAt?: string
    }
  ): Promise<void> {
    await this.init()

    return new Promise((resolve, reject) => {
      try {
        let abortReason: Error | null = null
        const tx = this.getTransaction(['completed_transactions', 'offline_queue'], 'readwrite')

        tx.oncomplete = () => resolve()
        tx.onerror = () =>
          reject(abortReason || tx.error || new Error('Failed to update retryable transaction'))
        tx.onabort = (e: any) =>
          reject(
            abortReason ||
              tx.error ||
              (e?.target as any)?.error ||
              new Error('Retryable transaction aborted')
          )

        const completedStore = tx.objectStore('completed_transactions')
        const queueStore = tx.objectStore('offline_queue')

        const getReq = completedStore.get(clientIntakeUuid)
        getReq.onsuccess = () => {
          const existing = getReq.result as CollectionTransaction | undefined
          if (existing) {
            existing.syncStatus = 'RETRYABLE'
            existing.syncErrorCode = retryData.errorCode || null
            existing.syncErrorMessage = retryData.errorReason
            completedStore.put(existing)
          }

          const qReq = queueStore.get(`EVT-${clientIntakeUuid}`)
          qReq.onsuccess = () => {
            let item = qReq.result as OfflineQueueItem | undefined
            const applyRetry = (targetItem: OfflineQueueItem) => {
              targetItem.status = 'RETRYABLE'
              targetItem.syncQueueStatus = 'RETRYABLE'
              targetItem.retryCount = (targetItem.retryCount || 0) + 1
              targetItem.errorReason = retryData.errorReason
              targetItem.lastError = retryData.errorReason
              targetItem.errorCode = retryData.errorCode || null
              const nextTime =
                retryData.nextRetryAt || new Date(Date.now() + 5000).toISOString()
              targetItem.nextRetryAt = nextTime
              targetItem.nextAttemptAt = nextTime
              const attemptedAt = new Date().toISOString()
              targetItem.lastAttemptedAt = attemptedAt
              targetItem.lastAttemptAt = attemptedAt
              queueStore.put(targetItem)
            }

            if (!item) {
              const altReq = queueStore.get(clientIntakeUuid)
              altReq.onsuccess = () => {
                item = altReq.result as OfflineQueueItem | undefined
                if (item) applyRetry(item)
              }
            } else {
              applyRetry(item)
            }
          }
        }

        getReq.onerror = () => {
          try {
            tx.abort()
          } catch {}
          reject(getReq.error || new Error(`Failed to read transaction: ${clientIntakeUuid}`))
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Sets in-flight status for a batch of transactions about to be submitted over the network.
   */
  public async markTransactionsSyncing(clientIntakeUuids: string[]): Promise<void> {
    if (!clientIntakeUuids || clientIntakeUuids.length === 0) return
    await this.init()

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction(['completed_transactions', 'offline_queue'], 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed to mark transactions as syncing'))
        tx.onabort = () => reject(tx.error || new Error('Syncing status transaction aborted'))

        const completedStore = tx.objectStore('completed_transactions')
        const queueStore = tx.objectStore('offline_queue')
        const nowIso = new Date().toISOString()

        for (const uuid of clientIntakeUuids) {
          const compReq = completedStore.get(uuid)
          compReq.onsuccess = () => {
            const txn = compReq.result as CollectionTransaction | undefined
            if (txn && txn.syncStatus !== 'SYNCED_CLOUD') {
              txn.syncStatus = 'SYNCING'
              completedStore.put(txn)
            }
          }

          const qReq = queueStore.get(`EVT-${uuid}`)
          qReq.onsuccess = () => {
            let item = qReq.result as OfflineQueueItem | undefined
            const markItemSyncing = (targetItem: OfflineQueueItem) => {
              targetItem.status = 'SYNCING'
              targetItem.syncQueueStatus = 'SYNCING'
              targetItem.lastAttemptedAt = nowIso
              targetItem.lastAttemptAt = nowIso
              queueStore.put(targetItem)
            }

            if (item) {
              markItemSyncing(item)
            } else {
              const altReq = queueStore.get(uuid)
              altReq.onsuccess = () => {
                item = altReq.result as OfflineQueueItem | undefined
                if (item) markItemSyncing(item)
              }
            }
          }
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Recovers any records stuck in 'SYNCING' state due to an unexpected process crash,
   * tab closure, power outage, or browser reload. Returns them to 'RETRYABLE'.
   */
  public async recoverStaleSyncingItems(staleTimeoutMs = 60000): Promise<number> {
    await this.init()

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction(['completed_transactions', 'offline_queue'], 'readwrite')
        let recoveredCount = 0

        tx.oncomplete = () => resolve(recoveredCount)
        tx.onerror = () => reject(tx.error || new Error('Failed to recover stale syncing items'))
        tx.onabort = () => reject(tx.error || new Error('Stale recovery transaction aborted'))

        const completedStore = tx.objectStore('completed_transactions')
        const queueStore = tx.objectStore('offline_queue')
        const req = queueStore.getAll()

        req.onsuccess = () => {
          const items: OfflineQueueItem[] = req.result || []
          const now = Date.now()

          for (const item of items) {
            if (item.status === 'SYNCING' || item.syncQueueStatus === 'SYNCING') {
              const rawAttempt = item.lastAttemptAt || item.lastAttemptedAt
              const parsedAttempt = rawAttempt ? Date.parse(rawAttempt) : 0
              const lastAttempt = Number.isFinite(parsedAttempt) ? parsedAttempt : 0
              if (now - lastAttempt > staleTimeoutMs || lastAttempt === 0) {
                item.status = 'FAILED'
                item.syncQueueStatus = 'RETRYABLE'
                item.errorReason = 'Interrupted during sync flight (recovered on startup)'
                item.lastError = item.lastError || item.errorReason
                queueStore.put(item)
                recoveredCount++

                const uuid = item.clientIntakeUuid || item.transactionId
                if (uuid) {
                  const compReq = completedStore.get(uuid)
                  compReq.onsuccess = () => {
                    const txn = compReq.result as CollectionTransaction | undefined
                    if (txn && txn.syncStatus === 'SYNCING') {
                      txn.syncStatus = 'RETRYABLE'
                      txn.syncErrorMessage = txn.syncErrorMessage || item.errorReason
                      completedStore.put(txn)
                    }
                  }
                }
              }
            }
          }
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Retrieves pending or retryable items that are ready for immediate network transmission.
   * - Status must be PENDING, QUEUED, RETRYABLE, or FAILED.
   * - Excludes REJECTED, MANUAL_REVIEW, DEVICE_BLOCKED, and SYNCED records.
   * - nextRetryAt must be elapsed.
   * - FIFO order by collection timestamp.
   */
  public async getEligibleQueueItems(limit = 100): Promise<OfflineQueueItem[]> {
    await this.init()

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('offline_queue', 'readonly')
        const store = tx.objectStore('offline_queue')
        const req = store.getAll()

        req.onsuccess = () => {
          const items: OfflineQueueItem[] = req.result || []
          const now = Date.now()

          const eligible = items.filter((item) => {
            const st = item.syncQueueStatus || item.status
            let shouldInclude = false
            switch (st) {
              case 'PENDING':
              case 'QUEUED':
              case 'RETRYABLE':
              case 'FAILED':
                shouldInclude = !item.errorCode?.startsWith('PERM_')
                break
              case 'SYNCING':
              case 'WAITING_CUSTOMER_RECONCILIATION':
              case 'WAITING_CUSTOMER_APPROVAL':
              case 'REJECTED':
              case 'MANUAL_REVIEW':
              case 'AUTH_REQUIRED':
              case 'DEVICE_AUTH_REQUIRED':
              case 'DEVICE_BLOCKED':
              case 'SYNCED':
              case 'RESOLVED':
              default:
                shouldInclude = false
            }

            if (!shouldInclude) return false

            // Enforce backoff scheduling
            const nextAt = item.nextAttemptAt || item.nextRetryAt
            if (nextAt) {
              const retryTime = new Date(nextAt).getTime()
              if (Number.isFinite(retryTime) && retryTime > now) {
                return false
              }
            }

            return true
          })

          // Sort FIFO by collection timestamp
          eligible.sort((a, b) => {
            const tA = new Date(a.timestamp || a.transaction?.timestamp || 0).getTime()
            const tB = new Date(b.timestamp || b.transaction?.timestamp || 0).getTime()
            return tA - tB
          })

          resolve(eligible.slice(0, limit))
        }

        req.onerror = () => reject(req.error || new Error('Failed to read eligible queue items'))
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Returns a complete breakdown of offline queue items by state.
   */
  public async getQueueSummary(): Promise<{
    pending: number
    waitingCustomerReconciliation: number
    waitingCustomerApproval: number
    syncing: number
    synced: number
    retryable: number
    rejected: number
    manualReview: number
    authRequired: number
    deviceAuthRequired: number
    deviceBlocked: number
    total: number
  }> {
    await this.init()

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('offline_queue', 'readonly')
        const store = tx.objectStore('offline_queue')
        const req = store.getAll()

        req.onsuccess = () => {
          const items: OfflineQueueItem[] = req.result || []
          let pending = 0
          let waitingCustomerReconciliation = 0
          let waitingCustomerApproval = 0
          let syncing = 0
          let synced = 0
          let retryable = 0
          let rejected = 0
          let manualReview = 0
          let authRequired = 0
          let deviceAuthRequired = 0
          let deviceBlocked = 0

          for (const item of items) {
            const st = item.syncQueueStatus || item.status
            switch (st) {
              case 'PENDING':
              case 'QUEUED':
                pending++
                break
              case 'WAITING_CUSTOMER_RECONCILIATION':
                waitingCustomerReconciliation++
                break
              case 'WAITING_CUSTOMER_APPROVAL':
                waitingCustomerApproval++
                break
              case 'SYNCING':
                syncing++
                break
              case 'SYNCED':
              case 'RESOLVED':
                synced++
                break
              case 'RETRYABLE':
              case 'FAILED':
                retryable++
                break
              case 'REJECTED':
                rejected++
                break
              case 'MANUAL_REVIEW':
                manualReview++
                break
              case 'AUTH_REQUIRED':
                authRequired++
                break
              case 'DEVICE_AUTH_REQUIRED':
                deviceAuthRequired++
                break
              case 'DEVICE_BLOCKED':
                deviceBlocked++
                break
              default:
                pending++
            }
          }

          resolve({
            pending,
            waitingCustomerReconciliation,
            waitingCustomerApproval,
            syncing,
            synced,
            retryable,
            rejected,
            manualReview,
            authRequired,
            deviceAuthRequired,
            deviceBlocked,
            total: items.length,
          })
        }

        req.onerror = () => reject(req.error || new Error('Failed to calculate queue summary'))
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Offline Session Authorization Caching & Scope Binding
   */
  public async saveSessionOfflineAuth(
    sessionCodeOrIdOrAuth: string | { token: string; payload?: any; sessionId?: string; sessionCode?: string },
    auth?: { token: string; payload: any }
  ): Promise<void> {
    if (typeof sessionCodeOrIdOrAuth === 'object' && sessionCodeOrIdOrAuth !== null) {
      const token = sessionCodeOrIdOrAuth.token
      const payload = (sessionCodeOrIdOrAuth as any).payload || sessionCodeOrIdOrAuth
      const keyId = (sessionCodeOrIdOrAuth as any).sessionId || (sessionCodeOrIdOrAuth as any).sessionCode || 'active'
      await this.setMetadata(`session_offline_auth_${keyId}`, { token, payload })
      await this.setMetadata('active_session_offline_auth', { token, payload })
      return
    }
    await this.setMetadata(`session_offline_auth_${sessionCodeOrIdOrAuth}`, auth)
    await this.setMetadata('active_session_offline_auth', auth)
  }

  public async getSessionOfflineAuth(
    sessionCodeOrId: string
  ): Promise<{ token: string; payload: any } | null> {
    return (await this.getMetadata(`session_offline_auth_${sessionCodeOrId}`)) || null
  }

  public async getActiveSessionOfflineAuth(
    sessionCodeOrId?: string
  ): Promise<{ token: string; payload: any } | null> {
    if (sessionCodeOrId) {
      const specific = await this.getMetadata(`session_offline_auth_${sessionCodeOrId}`)
      if (specific) return specific
    }
    return (await this.getMetadata('active_session_offline_auth')) || null
  }

  // ============================================================================
  // AUTHORITATIVE OFFLINE DIRECTORY SNAPSHOT, PROVISIONAL REGISTRATIONS,
  // ENCRYPTED BIOMETRICS, DAIRY DEBIT CARDS & DAIRY MILK SALES QUEUE
  // ============================================================================

  public async replaceDirectorySnapshot(params: {
    dairyId: string
    centerId?: string | null
    customers: CustomerIdentity[]
    tombstones?: Array<{ customerId: string }>
    meta: DirectorySyncMetadata
  }): Promise<void> {
    await this.init()
    const targetDairy = params.dairyId.trim().toLowerCase()
    const targetCenter = params.centerId && params.centerId.trim() ? params.centerId.trim().toLowerCase() : null
    const tombSet = new Set((params.tombstones || []).map((t) => t.customerId))

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction(['customers_cache', 'directory_sync_meta'], 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed atomic directory snapshot replacement'))
        tx.onabort = () => reject(tx.error || new Error('Directory snapshot replacement aborted'))

        const custStore = tx.objectStore('customers_cache')
        const getAllReq = custStore.getAll()
        getAllReq.onsuccess = () => {
          const existing: CustomerIdentity[] = getAllReq.result || []
          for (const rec of existing) {
            const sameDairy = rec.dairyId && rec.dairyId.trim().toLowerCase() === targetDairy
            const sameCenter = !targetCenter || (rec.centerId && rec.centerId.trim().toLowerCase() === targetCenter)
            if (sameDairy && (sameCenter || tombSet.has(rec.id))) {
              custStore.delete(rec.id)
            }
          }
          for (const cust of params.customers) {
            custStore.put({
              ...cust,
              dairyId: cust.dairyId || params.dairyId,
              centerId: cust.centerId || params.centerId || undefined,
            })
          }
          tx.objectStore('directory_sync_meta').put(params.meta)
        }
        getAllReq.onerror = () => reject(getAllReq.error || new Error('Failed scanning existing customer cache'))
      } catch (err) {
        reject(err)
      }
    })
  }

  public async saveDirectorySyncMeta(meta: DirectorySyncMetadata): Promise<void> {
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('directory_sync_meta', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed saving directory sync metadata'))
        tx.objectStore('directory_sync_meta').put(meta)
      } catch (err) {
        reject(err)
      }
    })
  }

  public async getDirectorySyncMeta(dairyId: string, centerId?: string | null): Promise<DirectorySyncMetadata | null> {
    await this.init()
    const key = `dir_${dairyId}_${centerId || 'ORG'}`
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('directory_sync_meta', 'readonly')
        const req = tx.objectStore('directory_sync_meta').get(key)
        req.onsuccess = () => resolve(req.result || null)
        req.onerror = () => reject(req.error || new Error('Failed reading directory sync metadata'))
      } catch (err) {
        reject(err)
      }
    })
  }

  public async searchCustomersOffline(params: {
    dairyId: string
    centerId?: string | null
    query?: string
    isDairyWideAuthorized?: boolean
  }): Promise<CustomerIdentity[]> {
    const cached = await this.getCustomersCache(params.dairyId, params.centerId || undefined, {
      isDairyWideAuthorized: params.isDairyWideAuthorized,
    })
    const pending = await this.getPendingRegistrations(params.dairyId, params.centerId || undefined)

    const provisionalAsCustomers: CustomerIdentity[] = pending
      .filter((p) => p.reconciliationStatus === 'PENDING_SERVER_RECONCILIATION' || p.reconciliationStatus === 'CONFLICT_REVIEW_REQUIRED')
      .map((p) => ({
        id: p.provisionalClientUuid,
        customerCode: `PROV-${p.provisionalClientUuid.slice(0, 6).toUpperCase()}`,
        farmerCode: `PROV-${p.provisionalClientUuid.slice(0, 6).toUpperCase()}`,
        fullName: p.fullName,
        mobileNumber: p.mobileNumber,
        village: p.village,
        preferredCategory: p.preferredCategory,
        permittedCategories: p.permittedCategories,
        dairyId: p.dairyId,
        centerId: p.centerId,
        status: 'PENDING_SERVER_RECONCILIATION',
        registrationStatus: 'PENDING_SERVER_RECONCILIATION',
        isProvisional: true,
        provisionalClientUuid: p.provisionalClientUuid,
        balanceDue: 0,
        rfidCardUid: p.rfidCardUid || undefined,
      }))

    const merged = [...cached, ...provisionalAsCustomers]
    const rawQ = (params.query || '').trim()
    if (!rawQ) return merged

    const qLower = rawQ.toLowerCase()
    const qDigits = rawQ.replace(/\D/g, '')
    const qRfid = normalizeRfidUid(rawQ)

    return merged.filter((c) => {
      if (c.fullName?.toLowerCase().includes(qLower)) return true
      if (c.customerCode?.toLowerCase().includes(qLower)) return true
      if (c.farmerCode?.toLowerCase().includes(qLower)) return true
      if (c.village?.toLowerCase().includes(qLower)) return true
      if (qRfid && c.rfidCardUid && normalizeRfidUid(c.rfidCardUid).includes(qRfid)) return true
      const mDigits = (c.mobileNumber || '').replace(/\D/g, '')
      if (qDigits.length >= 4 && mDigits.includes(qDigits)) return true
      if (c.mobileNumber?.toLowerCase().includes(qLower)) return true
      return false
    })
  }

  public async savePendingRegistration(record: ProvisionalCustomerLocalRecord): Promise<void> {
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('pending_customer_registrations', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed saving provisional customer registration'))
        tx.objectStore('pending_customer_registrations').put(record)
      } catch (err) {
        reject(err)
      }
    })
  }

  public async getPendingRegistrations(
    dairyId?: string,
    centerId?: string
  ): Promise<ProvisionalCustomerLocalRecord[]> {
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('pending_customer_registrations', 'readonly')
        const req = tx.objectStore('pending_customer_registrations').getAll()
        req.onsuccess = () => {
          let list: ProvisionalCustomerLocalRecord[] = req.result || []
          if (dairyId) {
            list = list.filter((r) => r.dairyId?.toLowerCase() === dairyId.toLowerCase())
          }
          if (centerId) {
            list = list.filter((r) => !r.centerId || r.centerId.toLowerCase() === centerId.toLowerCase())
          }
          list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          resolve(list)
        }
        req.onerror = () => reject(req.error || new Error('Failed reading pending registrations'))
      } catch (err) {
        reject(err)
      }
    })
  }

  /**
   * Marks a dependent collection transaction into an explicit, non-fatal waiting dependency
   * state (`WAITING_CUSTOMER_RECONCILIATION` or `WAITING_CUSTOMER_APPROVAL`), preserving
   * its original `offlineAuthorizationToken` and `idempotencyKey`.
   */
  public async markTransactionWaitingCustomerDependency(
    clientIntakeUuid: string,
    info: {
      status: 'WAITING_CUSTOMER_RECONCILIATION' | 'WAITING_CUSTOMER_APPROVAL'
      errorCode: string
      errorMessage: string
    }
  ): Promise<void> {
    await this.init()

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction(['completed_transactions', 'offline_queue'], 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed marking customer dependency state'))

        const completedStore = tx.objectStore('completed_transactions')
        const queueStore = tx.objectStore('offline_queue')
        const nowIso = new Date().toISOString()

        const cReq = completedStore.get(clientIntakeUuid)
        cReq.onsuccess = () => {
          const existing = cReq.result as CollectionTransaction | undefined
          if (existing && existing.syncStatus !== 'SYNCED_CLOUD') {
            existing.syncStatus = info.status
            existing.syncErrorCode = info.errorCode
            existing.syncErrorMessage = info.errorMessage
            completedStore.put(existing)
          }
        }

        const qReq = queueStore.get(`EVT-${clientIntakeUuid}`)
        qReq.onsuccess = () => {
          const applyWait = (item: OfflineQueueItem | undefined) => {
            if (!item) return
            const cur = item.syncQueueStatus || item.status
            if (cur === 'SYNCED' || cur === 'RESOLVED' || cur === 'DEVICE_BLOCKED') return
            item.status = info.status
            item.syncQueueStatus = info.status
            item.errorCode = info.errorCode
            item.errorReason = info.errorMessage
            item.lastError = info.errorMessage
            item.lastAttemptedAt = nowIso
            item.lastAttemptAt = nowIso
            if (item.transaction) {
              item.transaction.syncStatus = info.status
            }
            queueStore.put(item)
          }
          if (qReq.result) {
            applyWait(qReq.result)
          } else {
            const altReq = queueStore.get(clientIntakeUuid)
            altReq.onsuccess = () => applyWait(altReq.result)
          }
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  public async remapDependentTransactionsCustomer(params: {
    provisionalClientUuid: string
    resolvedCustomerId: string
    resolvedFarmerCode: string
    resolvedFullName?: string
    releaseToPending?: boolean
  }): Promise<number> {
    await this.init()
    let updatedCount = 0
    const releaseToPending = params.releaseToPending !== false
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction(['offline_queue', 'completed_transactions'], 'readwrite')
        tx.oncomplete = () => resolve(updatedCount)
        tx.onerror = () => reject(tx.error || new Error('Failed remapping provisional customer references'))

        const qStore = tx.objectStore('offline_queue')
        const qReq = qStore.getAll()
        qReq.onsuccess = () => {
          const items: OfflineQueueItem[] = qReq.result || []
          for (const item of items) {
            const matchesCustomer =
              item.transaction?.customerId === params.provisionalClientUuid ||
              item.transaction?.customerId === params.resolvedCustomerId
            if (!matchesCustomer) continue

            item.customerCode = params.resolvedFarmerCode
            if (params.resolvedFullName) item.customerName = params.resolvedFullName
            item.transaction.customerId = params.resolvedCustomerId
            item.transaction.customerCode = params.resolvedFarmerCode
            if (params.resolvedFullName) item.transaction.customerName = params.resolvedFullName
            item.transaction.isProvisionalCustomer = false

            const st = item.syncQueueStatus || item.status
            const isRecoverableWait =
              st === 'WAITING_CUSTOMER_RECONCILIATION' ||
              st === 'WAITING_CUSTOMER_APPROVAL' ||
              (st === 'MANUAL_REVIEW' && item.errorCode === 'PROVISIONAL_CUSTOMER_UNRESOLVED')

            if (releaseToPending && isRecoverableWait) {
              item.status = 'PENDING'
              item.syncQueueStatus = 'PENDING'
              item.errorCode = null
              item.errorReason = null
              item.lastError = null
              item.nextAttemptAt = null
              item.nextRetryAt = null
              item.transaction.syncStatus = 'PENDING_OFFLINE'
              item.transaction.syncErrorCode = null
              item.transaction.syncErrorMessage = null
            }
            // Strictly preserve offlineAuthorizationToken and idempotencyKey
            qStore.put(item)
            updatedCount++
          }
        }

        const cStore = tx.objectStore('completed_transactions')
        const cReq = cStore.getAll()
        cReq.onsuccess = () => {
          const txns: CollectionTransaction[] = cReq.result || []
          for (const t of txns) {
            if (
              t.customerId === params.provisionalClientUuid ||
              t.customerId === params.resolvedCustomerId
            ) {
              t.customerId = params.resolvedCustomerId
              t.customerCode = params.resolvedFarmerCode
              if (params.resolvedFullName) t.customerName = params.resolvedFullName
              t.isProvisionalCustomer = false
              const st = t.syncStatus
              if (
                releaseToPending &&
                (st === 'WAITING_CUSTOMER_RECONCILIATION' ||
                  st === 'WAITING_CUSTOMER_APPROVAL' ||
                  (st === 'MANUAL_REVIEW' && t.syncErrorCode === 'PROVISIONAL_CUSTOMER_UNRESOLVED'))
              ) {
                t.syncStatus = 'PENDING_OFFLINE'
                t.syncErrorCode = null
                t.syncErrorMessage = null
              }
              cStore.put(t)
            }
          }
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  public async replaceEncryptedFaceTemplates(params: {
    dairyId: string
    centerId?: string | null
    records: EncryptedEmbeddingRecord[]
  }): Promise<void> {
    await this.init()
    const targetDairy = params.dairyId.trim().toLowerCase()
    const targetCenter = params.centerId?.trim().toLowerCase() || null

    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('face_templates_encrypted', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed storing encrypted biometric templates'))

        const store = tx.objectStore('face_templates_encrypted')
        const existingReq = store.getAll()
        existingReq.onsuccess = () => {
          const existing: EncryptedEmbeddingRecord[] = existingReq.result || []
          for (const rec of existing) {
            const sameDairy = rec.dairyId?.toLowerCase() === targetDairy
            const sameCenter = !targetCenter || rec.centerId?.toLowerCase() === targetCenter
            if (sameDairy && sameCenter) {
              store.delete(rec.id)
            }
          }
          for (const rec of params.records) {
            store.put(rec)
          }
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  public async getEncryptedFaceTemplates(
    dairyId: string,
    centerId?: string | null
  ): Promise<EncryptedEmbeddingRecord[]> {
    await this.init()
    const targetDairy = dairyId.trim().toLowerCase()
    const targetCenter = centerId?.trim().toLowerCase() || null
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('face_templates_encrypted', 'readonly')
        const req = tx.objectStore('face_templates_encrypted').getAll()
        req.onsuccess = () => {
          const all: EncryptedEmbeddingRecord[] = req.result || []
          const filtered = all.filter((r) => {
            if (!r.dairyId || r.dairyId.toLowerCase() !== targetDairy) return false
            if (r.enrollmentStatus !== 'ACTIVE') return false
            if (targetCenter && r.centerId && r.centerId.toLowerCase() !== targetCenter) return false
            return true
          })
          resolve(filtered)
        }
        req.onerror = () => reject(req.error || new Error('Failed reading encrypted face templates'))
      } catch (err) {
        reject(err)
      }
    })
  }

  public async upsertDairyDebitCardCache(card: DairyDebitCardSession): Promise<void> {
    await this.init()
    const normalized = normalizeRfidUid(card.cardUid)
    if (!normalized) return
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('dairy_debit_cards_cache', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed updating dairy debit card cache'))
        tx.objectStore('dairy_debit_cards_cache').put({
          ...card,
          cardUid: normalized,
        })
      } catch (err) {
        reject(err)
      }
    })
  }

  public async updateDairyDebitCardStatus(
    dairyId: string,
    rawCardUid: string,
    status: DairyDebitCardSession['status']
  ): Promise<void> {
    await this.init()
    const normalized = normalizeRfidUid(rawCardUid)
    if (!normalized) return
    const targetDairy = dairyId.trim().toLowerCase()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('dairy_debit_cards_cache', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed updating cached dairy debit card status'))
        const store = tx.objectStore('dairy_debit_cards_cache')
        const req = store.get(normalized)
        req.onsuccess = () => {
          const card: DairyDebitCardSession | undefined = req.result
          if (card && (!card.dairyId || card.dairyId.toLowerCase() === targetDairy)) {
            store.put({ ...card, status })
          }
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  public async saveDairyDebitCardsCache(dairyId: string, cards: DairyDebitCardSession[]): Promise<void> {
    await this.init()
    const targetDairy = dairyId.trim().toLowerCase()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('dairy_debit_cards_cache', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed saving dairy debit cards cache'))
        const store = tx.objectStore('dairy_debit_cards_cache')
        const req = store.getAll()
        req.onsuccess = () => {
          const existing: DairyDebitCardSession[] = req.result || []
          for (const row of existing) {
            if (row.dairyId?.toLowerCase() === targetDairy) {
              store.delete(row.cardUid)
            }
          }
          for (const c of cards) {
            store.put({
              ...c,
              cardUid: normalizeRfidUid(c.cardUid),
              dairyId: c.dairyId || dairyId,
            })
          }
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  public async lookupDairyDebitCardOfflineDetailed(
    rawCardUid: string,
    dairyId: string,
    centerId?: string | null
  ): Promise<{ card: DairyDebitCardSession | null; centerMismatch: boolean }> {
    await this.init()
    const normalized = normalizeRfidUid(rawCardUid)
    if (!normalized) return { card: null, centerMismatch: false }
    const targetDairy = dairyId.trim().toLowerCase()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('dairy_debit_cards_cache', 'readonly')
        const req = tx.objectStore('dairy_debit_cards_cache').get(normalized)
        req.onsuccess = () => {
          const card: DairyDebitCardSession | undefined = req.result
          if (!card || card.dairyId?.toLowerCase() !== targetDairy) {
            resolve({ card: null, centerMismatch: false })
            return
          }
          if (card.centerId && centerId && card.centerId.toLowerCase() !== centerId.toLowerCase()) {
            resolve({ card, centerMismatch: true })
            return
          }
          resolve({ card, centerMismatch: false })
        }
        req.onerror = () => reject(req.error || new Error('Failed looking up dairy debit card offline'))
      } catch (err) {
        reject(err)
      }
    })
  }

  public async lookupDairyDebitCardOffline(
    rawCardUid: string,
    dairyId: string,
    centerId?: string | null
  ): Promise<DairyDebitCardSession | null> {
    const res = await this.lookupDairyDebitCardOfflineDetailed(rawCardUid, dairyId, centerId)
    if (res.centerMismatch) return null
    return res.card
  }

  public async saveDairySalesRatesCache(dairyId: string, rates: DairySalesRateConfigDTO[]): Promise<void> {
    await this.init()
    const targetDairy = dairyId.trim().toLowerCase()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('dairy_sales_rates_cache', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed saving dairy sales rates cache'))
        const store = tx.objectStore('dairy_sales_rates_cache')
        const req = store.getAll()
        req.onsuccess = () => {
          const existing: DairySalesRateConfigDTO[] = req.result || []
          for (const row of existing) {
            if (row.organizationId?.toLowerCase() === targetDairy) {
              store.delete(row.id)
            }
          }
          for (const r of rates) {
            store.put(r)
          }
        }
      } catch (err) {
        reject(err)
      }
    })
  }

  public async getDairySalesRatesOffline(
    dairyId: string,
    centerId?: string | null
  ): Promise<DairySalesRateConfigDTO[]> {
    await this.init()
    const targetDairy = dairyId.trim().toLowerCase()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('dairy_sales_rates_cache', 'readonly')
        const req = tx.objectStore('dairy_sales_rates_cache').getAll()
        req.onsuccess = () => {
          const list: DairySalesRateConfigDTO[] = req.result || []
          const active = list.filter((r) => {
            if (!r.organizationId || r.organizationId.toLowerCase() !== targetDairy) return false
            if (!r.isActive) return false
            if (r.centerId && centerId && r.centerId.toLowerCase() !== centerId.toLowerCase()) return false
            return true
          })
          resolve(active)
        }
        req.onerror = () => reject(req.error || new Error('Failed reading dairy sales rates cache'))
      } catch (err) {
        reject(err)
      }
    })
  }

  public async saveSnfFormulaCache(config: SnfFormulaConfigDTO): Promise<void> {
    await this.init()
    const key = `snf_${config.organizationId}_${config.centerId || 'ORG'}`
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('snf_formula_cache', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed caching SNF formula config'))
        tx.objectStore('snf_formula_cache').put({ ...config, key })
      } catch (err) {
        reject(err)
      }
    })
  }

  public async getSnfFormulaCache(dairyId: string, centerId?: string | null): Promise<SnfFormulaConfigDTO> {
    await this.init()
    const centerKey = centerId ? `snf_${dairyId}_${centerId}` : null
    const orgKey = `snf_${dairyId}_ORG`
    return new Promise((resolve) => {
      try {
        const tx = this.getTransaction('snf_formula_cache', 'readonly')
        const store = tx.objectStore('snf_formula_cache')
        if (centerKey) {
          const cReq = store.get(centerKey)
          cReq.onsuccess = () => {
            if (cReq.result) {
              resolve(cReq.result)
              return
            }
            const oReq = store.get(orgKey)
            oReq.onsuccess = () =>
              resolve(oReq.result || { ...DEFAULT_SNF_FORMULA_CONFIG, organizationId: dairyId, centerId: centerId || null })
            oReq.onerror = () =>
              resolve({ ...DEFAULT_SNF_FORMULA_CONFIG, organizationId: dairyId, centerId: centerId || null })
          }
          cReq.onerror = () =>
            resolve({ ...DEFAULT_SNF_FORMULA_CONFIG, organizationId: dairyId, centerId: centerId || null })
        } else {
          const oReq = store.get(orgKey)
          oReq.onsuccess = () =>
            resolve(oReq.result || { ...DEFAULT_SNF_FORMULA_CONFIG, organizationId: dairyId, centerId: null })
          oReq.onerror = () =>
            resolve({ ...DEFAULT_SNF_FORMULA_CONFIG, organizationId: dairyId, centerId: null })
        }
      } catch {
        resolve({ ...DEFAULT_SNF_FORMULA_CONFIG, organizationId: dairyId, centerId: centerId || null })
      }
    })
  }

  public async enqueueDairyMilkSale(item: DairyMilkSaleQueueItem): Promise<void> {
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('dairy_sales_queue', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed queuing dairy milk sale'))
        tx.objectStore('dairy_sales_queue').put(item)
      } catch (err) {
        reject(err)
      }
    })
  }

  public async getDairyMilkSalesQueue(dairyId?: string): Promise<DairyMilkSaleQueueItem[]> {
    await this.init()
    return new Promise((resolve, reject) => {
      try {
        const tx = this.getTransaction('dairy_sales_queue', 'readonly')
        const req = tx.objectStore('dairy_sales_queue').getAll()
        req.onsuccess = () => {
          let rows: DairyMilkSaleQueueItem[] = req.result || []
          if (dairyId) {
            rows = rows.filter((r) => r.dairyId?.toLowerCase() === dairyId.toLowerCase())
          }
          rows.sort((a, b) => new Date(b.deviceCapturedAt).getTime() - new Date(a.deviceCapturedAt).getTime())
          resolve(rows)
        }
        req.onerror = () => reject(req.error || new Error('Failed reading dairy sales queue'))
      } catch (err) {
        reject(err)
      }
    })
  }

  public async clearAllStoresForTesting(): Promise<void> {
    await this.init()
    const stores = [
      'completed_transactions',
      'offline_queue',
      'sync_metadata',
      'rate_charts_cache',
      'customers_cache',
      'active_session',
    ]
    const tx = this.getTransaction(stores, 'readwrite')
    for (const s of stores) {
      tx.objectStore(s).clear()
    }
    return new Promise((resolve) => {
      tx.oncomplete = () => resolve()
    })
  }
}

export const localDB = new LocalCollectionDB()
