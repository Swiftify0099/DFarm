// DFarm Dairy Admin Web — Tenant-Scoped IndexedDB Persistence Manager
// Mirrors authoritative dairy tenant database records locally per dairyId
// so product catalogs, inventory stock, movements, and sales stay fast, isolated, and resilient.

import type {
  FeedCategory,
  FeedProduct,
  FeedStockMovement,
  CustomerFeedSale,
} from '@/types'

const DB_NAME = 'dfarm_dairy_admin_db'
const DB_VERSION = 1

const STORES = {
  FEED_PRODUCTS: 'feed_products',
  FEED_CATEGORIES: 'feed_categories',
  FEED_MOVEMENTS: 'feed_movements',
  FEED_SALES: 'feed_sales',
  SYNC_META: 'dairy_sync_meta',
} as const

export interface DairyFeedSyncMeta {
  key: string
  dairyId: string
  lastProductsSyncAt?: string
  lastMovementsSyncAt?: string
  lastSalesSyncAt?: string
  productCount?: number
}

interface StoredRecord<T> {
  storageKey: string
  dairyId: string
  id: string
  data: T
  updatedAt: string
}

function makeStorageKey(dairyId: string, id: string): string {
  return `${dairyId}::${id}`
}

export class DairyAdminIndexedDB {
  private db: IDBDatabase | null = null
  private initPromise: Promise<IDBDatabase | null> | null = null

  private isSupported(): boolean {
    return typeof indexedDB !== 'undefined'
  }

  public async init(): Promise<IDBDatabase | null> {
    if (!this.isSupported()) return null
    if (this.db) return this.db
    if (this.initPromise) return this.initPromise

    this.initPromise = new Promise((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, DB_VERSION)

        request.onupgradeneeded = (event) => {
          const db = (event.target as IDBOpenDBRequest).result
          const tx = (event.target as IDBOpenDBRequest).transaction

          const ensureStore = (name: string) => {
            let store: IDBObjectStore
            if (!db.objectStoreNames.contains(name)) {
              store = db.createObjectStore(name, { keyPath: 'storageKey' })
            } else if (tx) {
              store = tx.objectStore(name)
            } else {
              return
            }
            if (!store.indexNames.contains('dairyId')) {
              store.createIndex('dairyId', 'dairyId', { unique: false })
            }
          }

          ensureStore(STORES.FEED_PRODUCTS)
          ensureStore(STORES.FEED_CATEGORIES)
          ensureStore(STORES.FEED_MOVEMENTS)
          ensureStore(STORES.FEED_SALES)

          if (!db.objectStoreNames.contains(STORES.SYNC_META)) {
            db.createObjectStore(STORES.SYNC_META, { keyPath: 'key' })
          }
        }

        request.onsuccess = () => {
          this.db = request.result
          this.db.onversionchange = () => {
            this.db?.close()
            this.db = null
            this.initPromise = null
          }
          resolve(this.db)
        }

        request.onerror = () => {
          this.initPromise = null
          resolve(null)
        }
      } catch {
        this.initPromise = null
        resolve(null)
      }
    })

    return this.initPromise
  }

  private async getByDairy<T>(storeName: string, dairyId: string): Promise<T[]> {
    if (!dairyId) return []
    const db = await this.init()
    if (!db) return []

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly')
        const store = tx.objectStore(storeName)
        const idx = store.index('dairyId')
        const req = idx.getAll(IDBKeyRange.only(dairyId))
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? (req.result as StoredRecord<T>[]) : []
          resolve(rows.map((r) => r.data))
        }
        req.onerror = () => resolve([])
      } catch {
        resolve([])
      }
    })
  }

  private async replaceByDairy<T extends { id: string }>(
    storeName: string,
    dairyId: string,
    items: T[],
    metaField: keyof Omit<DairyFeedSyncMeta, 'key' | 'dairyId' | 'productCount'>,
    extraMeta?: Partial<DairyFeedSyncMeta>
  ): Promise<void> {
    if (!dairyId) return
    const db = await this.init()
    if (!db) return

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([storeName, STORES.SYNC_META], 'readwrite')
        const store = tx.objectStore(storeName)
        const idx = store.index('dairyId')
        const keysReq = idx.getAllKeys(IDBKeyRange.only(dairyId))

        keysReq.onsuccess = () => {
          const existingKeys = keysReq.result || []
          for (const key of existingKeys) {
            store.delete(key)
          }
          const now = new Date().toISOString()
          for (const item of items) {
            if (!item?.id) continue
            const record: StoredRecord<T> = {
              storageKey: makeStorageKey(dairyId, item.id),
              dairyId,
              id: item.id,
              data: item,
              updatedAt: now,
            }
            store.put(record)
          }

          const metaStore = tx.objectStore(STORES.SYNC_META)
          const metaKey = `feed:${dairyId}`
          const metaGet = metaStore.get(metaKey)
          metaGet.onsuccess = () => {
            const prev = (metaGet.result as DairyFeedSyncMeta | undefined) || {
              key: metaKey,
              dairyId,
            }
            metaStore.put({
              ...prev,
              ...extraMeta,
              key: metaKey,
              dairyId,
              [metaField]: now,
            })
          }
        }

        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
        tx.onabort = () => resolve()
      } catch {
        resolve()
      }
    })
  }

  private async upsertItem<T extends { id: string }>(
    storeName: string,
    dairyId: string,
    item: T
  ): Promise<void> {
    if (!dairyId || !item?.id) return
    const db = await this.init()
    if (!db) return

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite')
        const store = tx.objectStore(storeName)
        const record: StoredRecord<T> = {
          storageKey: makeStorageKey(dairyId, item.id),
          dairyId,
          id: item.id,
          data: item,
          updatedAt: new Date().toISOString(),
        }
        store.put(record)
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      } catch {
        resolve()
      }
    })
  }

  public async getFeedCategories(dairyId: string): Promise<FeedCategory[]> {
    const items = await this.getByDairy<FeedCategory>(STORES.FEED_CATEGORIES, dairyId)
    return items.sort((a, b) => a.name.localeCompare(b.name))
  }

  public async replaceFeedCategories(dairyId: string, categories: FeedCategory[]): Promise<void> {
    if (!dairyId) return
    const db = await this.init()
    if (!db) return

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORES.FEED_CATEGORIES, 'readwrite')
        const store = tx.objectStore(STORES.FEED_CATEGORIES)
        const idx = store.index('dairyId')
        const keysReq = idx.getAllKeys(IDBKeyRange.only(dairyId))
        keysReq.onsuccess = () => {
          for (const key of keysReq.result || []) {
            store.delete(key)
          }
          const now = new Date().toISOString()
          for (const cat of categories) {
            if (!cat?.id) continue
            store.put({
              storageKey: makeStorageKey(dairyId, cat.id),
              dairyId,
              id: cat.id,
              data: cat,
              updatedAt: now,
            })
          }
        }
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      } catch {
        resolve()
      }
    })
  }

  public async getFeedProducts(dairyId: string): Promise<FeedProduct[]> {
    const items = await this.getByDairy<FeedProduct>(STORES.FEED_PRODUCTS, dairyId)
    return items.sort((a, b) => a.name.localeCompare(b.name))
  }

  public async replaceFeedProducts(dairyId: string, products: FeedProduct[]): Promise<void> {
    await this.replaceByDairy(STORES.FEED_PRODUCTS, dairyId, products, 'lastProductsSyncAt', {
      productCount: products.length,
    })
  }

  public async upsertFeedProduct(dairyId: string, product: FeedProduct): Promise<void> {
    await this.upsertItem(STORES.FEED_PRODUCTS, dairyId, product)
  }

  public async getFeedMovements(dairyId: string): Promise<FeedStockMovement[]> {
    const items = await this.getByDairy<FeedStockMovement>(STORES.FEED_MOVEMENTS, dairyId)
    return items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
  }

  public async replaceFeedMovements(dairyId: string, movements: FeedStockMovement[]): Promise<void> {
    await this.replaceByDairy(STORES.FEED_MOVEMENTS, dairyId, movements, 'lastMovementsSyncAt')
  }

  public async getFeedSales(dairyId: string): Promise<CustomerFeedSale[]> {
    const items = await this.getByDairy<CustomerFeedSale>(STORES.FEED_SALES, dairyId)
    return items.sort((a, b) => new Date(b.purchaseDate).getTime() - new Date(a.purchaseDate).getTime())
  }

  public async replaceFeedSales(dairyId: string, sales: CustomerFeedSale[]): Promise<void> {
    await this.replaceByDairy(STORES.FEED_SALES, dairyId, sales, 'lastSalesSyncAt')
  }

  /**
   * Atomically persists a newly recorded feed sale AND decrements the matching product's
   * cached stock inside the associated dairy's IndexedDB store in a single transaction.
   */
  public async recordSaleAtomically(
    dairyId: string,
    sale: CustomerFeedSale,
    remainingStock?: number
  ): Promise<void> {
    if (!dairyId || !sale?.id) return
    const db = await this.init()
    if (!db) return

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([STORES.FEED_SALES, STORES.FEED_PRODUCTS, STORES.SYNC_META], 'readwrite')
        const now = new Date().toISOString()

        const salesStore = tx.objectStore(STORES.FEED_SALES)
        salesStore.put({
          storageKey: makeStorageKey(dairyId, sale.id),
          dairyId,
          id: sale.id,
          data: sale,
          updatedAt: now,
        })

        if (sale.productId) {
          const prodStore = tx.objectStore(STORES.FEED_PRODUCTS)
          const prodKey = makeStorageKey(dairyId, sale.productId)
          const prodGet = prodStore.get(prodKey)
          prodGet.onsuccess = () => {
            const rec = prodGet.result as StoredRecord<FeedProduct> | undefined
            if (rec?.data) {
              const nextStock =
                typeof remainingStock === 'number' && Number.isFinite(remainingStock)
                  ? remainingStock
                  : Math.max(0, Number(rec.data.availableStock || 0) - Number(sale.quantity || 0))
              prodStore.put({
                ...rec,
                data: {
                  ...rec.data,
                  availableStock: nextStock,
                  updatedAt: now,
                },
                updatedAt: now,
              })
            }
          }
        }

        const metaStore = tx.objectStore(STORES.SYNC_META)
        const metaKey = `feed:${dairyId}`
        const metaGet = metaStore.get(metaKey)
        metaGet.onsuccess = () => {
          const prev = (metaGet.result as DairyFeedSyncMeta | undefined) || {
            key: metaKey,
            dairyId,
          }
          metaStore.put({
            ...prev,
            key: metaKey,
            dairyId,
            lastSalesSyncAt: now,
          })
        }

        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
        tx.onabort = () => resolve()
      } catch {
        resolve()
      }
    })
  }

  public async getSyncMeta(dairyId: string): Promise<DairyFeedSyncMeta | null> {
    if (!dairyId) return null
    const db = await this.init()
    if (!db) return null

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORES.SYNC_META, 'readonly')
        const req = tx.objectStore(STORES.SYNC_META).get(`feed:${dairyId}`)
        req.onsuccess = () => resolve((req.result as DairyFeedSyncMeta) || null)
        req.onerror = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
  }

  public async clearDairyData(dairyId: string): Promise<void> {
    if (!dairyId) return
    const db = await this.init()
    if (!db) return

    return new Promise((resolve) => {
      try {
        const storeNames = [
          STORES.FEED_PRODUCTS,
          STORES.FEED_CATEGORIES,
          STORES.FEED_MOVEMENTS,
          STORES.FEED_SALES,
          STORES.SYNC_META,
        ]
        const tx = db.transaction(storeNames, 'readwrite')
        for (const name of [
          STORES.FEED_PRODUCTS,
          STORES.FEED_CATEGORIES,
          STORES.FEED_MOVEMENTS,
          STORES.FEED_SALES,
        ]) {
          const store = tx.objectStore(name)
          const idx = store.index('dairyId')
          const keysReq = idx.getAllKeys(IDBKeyRange.only(dairyId))
          keysReq.onsuccess = () => {
            for (const key of keysReq.result || []) {
              store.delete(key)
            }
          }
        }
        tx.objectStore(STORES.SYNC_META).delete(`feed:${dairyId}`)
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      } catch {
        resolve()
      }
    })
  }
}

export const dairyIndexedDb = new DairyAdminIndexedDB()
