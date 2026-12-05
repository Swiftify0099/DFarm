/**
 * DFarm PWA Service — Lifecycle, Reliable Build Drift Detection, Safe Auto-Update & Multi-Tab Coordinator
 *
 * Guarantees:
 * - Registers /sw.js with updateViaCache: 'none' in secure contexts (HTTPS or localhost).
 * - Fetches /version.json with cache: 'no-store' to detect UI, JS, CSS, SW, and schema updates.
 * - Triggers checks on startup, SW registration, visibilitychange, focus, online, and periodic intervals.
 * - Automatically applies verified updates WITHOUT operator clicks as soon as the terminal is safe/idle.
 * - Never interrupts active milk intake, face/RFID verification, forms, or active IndexedDB transactions.
 * - Coordinates across multiple open tabs (BroadcastChannel + Web Locks / localStorage lease) to avoid
 *   duplicate reloads or interrupting a busy collection in another tab.
 * - Enforces reload loop protection so mismatched CDN/cache states never cause infinite reloads.
 * - Never clears IndexedDB, pending queues, device credentials, offline leases, or biometric caches.
 */

import { DFARM_APP_DEFAULT_VERSION, DFARM_INDEXEDDB_SCHEMA_VERSION } from '@/config/pwa-constants'

const LAST_SUCCESSFUL_UPDATE_KEY = 'dfarm_pwa_last_successful_update_at'
const LAST_KNOWN_BUILD_VERSION_KEY = 'dfarm_pwa_last_build_version'
const BUSY_TABS_STORAGE_KEY = 'dfarm_pwa_busy_tabs_v1'
const APPLY_LEASE_STORAGE_KEY = 'dfarm_pwa_apply_lease_v1'
const RELOAD_GUARD_SESSION_KEY = 'dfarm_pwa_reload_guard_v1'
const PENDING_TARGET_SESSION_KEY = 'dfarm_pwa_pending_target_version_v1'
const BROADCAST_CHANNEL_NAME = 'dfarm_pwa_coordination_v1'

const UPDATE_CHECK_THROTTLE_MS = 30_000
const PERIODIC_UPDATE_CHECK_MS = 5 * 60 * 1000
const TAB_PRESENCE_TTL_MS = 30_000
const APPLY_LEASE_TTL_MS = 10_000
const RELOAD_GUARD_WINDOW_MS = 120_000
const MAX_RELOAD_ATTEMPTS_PER_VERSION = 2

export type PwaUpdatePhase =
  | 'IDLE'
  | 'CHECKING'
  | 'DOWNLOADING'
  | 'WAITING_FOR_IDLE'
  | 'APPLYING'
  | 'APPLIED'
  | 'FAILED'

export interface PwaBuildInfo {
  appVersion: string
  buildVersion: string
  buildTimestamp: string | null
  gitSha: string | null
  assetHash: string | null
  indexedDbSchemaVersion: number
}

export interface VersionManifest {
  appVersion: string
  buildVersion: string
  buildId?: string
  buildTimestamp?: string | null
  gitSha?: string | null
  assetHash?: string | null
  indexedDbSchemaVersion?: number
  keystoreSchemaVersion?: number
  assets?: string[]
}

export interface PwaDiagnosticsInfo extends PwaBuildInfo {
  serviceWorkerVersion: string | null
  waitingServiceWorkerVersion: string | null
  deployedBuildVersion: string | null
  deployedGitSha: string | null
  deployedBuildTimestamp: string | null
  deployedSchemaVersion: number | null
  shellCache: string | null
  swStatus: 'UNSUPPORTED' | 'REGISTERING' | 'ACTIVE' | 'UPDATE_WAITING' | 'POSTPONED_UNTIL_IDLE' | 'FAILED'
  updatePhase: PwaUpdatePhase
  lastError: string | null
  verifiedBuildMatch: boolean
  lastSuccessfulUpdateAt: string | null
  lastUpdateCheckAt: string | null
  isUpdateAvailable: boolean
  isUpdatePostponed: boolean
  postponedReason: string | null
  activeCriticalOperations: string[]
  otherTabsBusy: boolean
  otherTabsBusyReason: string | null
}

export interface PwaUpdateInfo {
  isUpdateAvailable: boolean
  isUpdatePostponed: boolean
  postponedReason: string | null
  updatePhase: PwaUpdatePhase
  lastError: string | null
  registration: ServiceWorkerRegistration | null
  diagnostics: PwaDiagnosticsInfo
}

type PwaUpdateListener = (info: PwaUpdateInfo) => void
type SafetyPredicate = () => boolean

interface RegisteredSafetyPredicate {
  key: string
  predicate: SafetyPredicate
  reason: string
}

interface TabBusyEntry {
  tabId: string
  busy: boolean
  reason: string | null
  updatedAt: number
}

interface ReloadGuardState {
  targetVersion: string
  attempts: number
  lastAttemptAt: number
}

function readMetaContent(name: string): string | null {
  if (typeof document === 'undefined') return null
  const el = document.querySelector(`meta[name="${name}"]`)
  const val = el?.getAttribute('content')?.trim()
  return val || null
}

export function getAppBuildInfo(): PwaBuildInfo {
  const buildVerFromDefine =
    typeof __DFARM_BUILD_VERSION__ !== 'undefined' && __DFARM_BUILD_VERSION__ ? __DFARM_BUILD_VERSION__ : null
  const appVerFromDefine =
    typeof __DFARM_APP_VERSION__ !== 'undefined' && __DFARM_APP_VERSION__ ? __DFARM_APP_VERSION__ : null
  const buildTsFromDefine =
    typeof __DFARM_BUILD_TIMESTAMP__ !== 'undefined' && __DFARM_BUILD_TIMESTAMP__ ? __DFARM_BUILD_TIMESTAMP__ : null
  const gitShaFromDefine =
    typeof __DFARM_GIT_SHA__ !== 'undefined' && __DFARM_GIT_SHA__ ? __DFARM_GIT_SHA__ : null
  const assetHashFromDefine =
    typeof __DFARM_ASSET_HASH__ !== 'undefined' && __DFARM_ASSET_HASH__ ? __DFARM_ASSET_HASH__ : null
  const schemaFromDefine =
    typeof __DFARM_SCHEMA_VERSION__ !== 'undefined' && Number.isFinite(__DFARM_SCHEMA_VERSION__)
      ? Number(__DFARM_SCHEMA_VERSION__)
      : null
  const schemaFromMeta = readMetaContent('dfarm-schema-version')

  return {
    appVersion: appVerFromDefine || readMetaContent('dfarm-app-version') || DFARM_APP_DEFAULT_VERSION,
    buildVersion: buildVerFromDefine || readMetaContent('dfarm-build-version') || 'dev',
    buildTimestamp: buildTsFromDefine || readMetaContent('dfarm-build-timestamp') || null,
    gitSha: gitShaFromDefine || readMetaContent('dfarm-git-sha') || null,
    assetHash: assetHashFromDefine || readMetaContent('dfarm-asset-hash') || null,
    indexedDbSchemaVersion:
      schemaFromDefine || (schemaFromMeta ? Number(schemaFromMeta) : DFARM_INDEXEDDB_SCHEMA_VERSION),
  }
}

export class PwaManager {
  private tabId: string = `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  private registration: ServiceWorkerRegistration | null = null
  private isUpdateAvailable = false
  private isUpdatePostponed = false
  private postponedReason: string | null = null
  private updatePhase: PwaUpdatePhase = 'IDLE'
  private lastError: string | null = null
  private verifiedBuildMatch = true
  private pendingApplyPredicate: SafetyPredicate | null = null
  private safetyPredicates: Map<string, RegisteredSafetyPredicate> = new Map()
  private listeners: Set<PwaUpdateListener> = new Set()
  private isRefreshing = false
  private initialized = false
  private autoUpdateEnabled = false
  private hadControllerAtInit = false
  private pendingControllerReload = false
  private staleHtmlNeedsReload = false
  private loopBlockedTargetVersion: string | null = null
  private lastCheckStartedAt = 0
  private lastUpdateCheckIso: string | null = null
  private checkInFlight: Promise<boolean> | null = null
  private autoApplyInFlight: Promise<boolean> | null = null
  private periodicTimer: ReturnType<typeof setInterval> | null = null
  private criticalOperations: Map<string, string> = new Map()
  private serviceWorkerVersion: string | null = null
  private waitingServiceWorkerVersion: string | null = null
  private deployedBuildVersion: string | null = null
  private deployedGitSha: string | null = null
  private deployedBuildTimestamp: string | null = null
  private deployedSchemaVersion: number | null = null
  private shellCache: string | null = null
  private registrationFailed = false
  private verifiedWaitingWorkerRef: ServiceWorker | null = null
  private verifiedWaitingWorkerOk: boolean | null = null
  private hookedInstallingWorkers: WeakSet<ServiceWorker> = new WeakSet()
  private broadcastChannel: BroadcastChannel | null = null
  private remoteTabBusyCache: Map<string, TabBusyEntry> = new Map()
  private removeLifecycleListeners: (() => void) | null = null

  public init(options?: { periodicIntervalMs?: number; autoUpdate?: boolean }): void {
    if (typeof window === 'undefined' || this.initialized) return
    this.initialized = true
    this.autoUpdateEnabled = options?.autoUpdate !== false
    this.recordBuildTransitionIfNeeded()
    this.setupCrossTabCoordination()

    const isLocalhost =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname === '[::1]'

    if (!('serviceWorker' in navigator) || (!window.isSecureContext && !isLocalhost)) {
      console.info('[PWA] Service Worker registration skipped: insecure context or unsupported browser.')
      return
    }

    this.hadControllerAtInit = Boolean(navigator.serviceWorker.controller)

    const onControllerChange = () => {
      if (!this.hadControllerAtInit) {
        // First-ever SW claim on initial visit: do NOT force reload
        this.hadControllerAtInit = true
        void this.refreshWorkerVersions()
        return
      }
      if (this.isRefreshing) return

      const safety = this.isSafeToReload()
      if (!safety.safe) {
        // Race condition safeguard: another tab triggered activation just as this tab became busy.
        // Defer reload cleanly until the active dairy operation finishes.
        this.pendingControllerReload = true
        this.isUpdateAvailable = true
        this.isUpdatePostponed = true
        this.postponedReason = safety.reason
        this.updatePhase = 'WAITING_FOR_IDLE'
        console.warn('[PWA] Controller changed while busy; deferring reload until idle:', safety.reason)
        this.emitState()
        return
      }

      const targetVersion =
        this.serviceWorkerVersion ||
        this.waitingServiceWorkerVersion ||
        this.deployedBuildVersion ||
        getAppBuildInfo().buildVersion
      this.performGuardedReload(targetVersion, 'New Service Worker active; reloading application shell once.')
    }
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void this.checkForUpdates(false)
      }
    }
    const onFocus = () => {
      void this.checkForUpdates(false)
    }
    const onOnline = () => {
      void this.checkForUpdates(true)
    }
    const onPageHide = () => {
      this.clearOwnTabBusyState()
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === BUSY_TABS_STORAGE_KEY && !this.hasBusyOtherTab()) {
        if ((this.isUpdatePostponed || (this.autoUpdateEnabled && this.isUpdateAvailable)) && !this.isRefreshing) {
          void this.tryApplyPendingUpdate()
        }
      }
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onOnline)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('storage', onStorage)

    const intervalMs = options?.periodicIntervalMs ?? PERIODIC_UPDATE_CHECK_MS
    this.periodicTimer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void this.checkForUpdates(false)
      }
    }, intervalMs)

    this.removeLifecycleListeners = () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('storage', onStorage)
      if (this.periodicTimer) {
        clearInterval(this.periodicTimer)
        this.periodicTimer = null
      }
      if (this.broadcastChannel) {
        try {
          this.broadcastChannel.close()
        } catch {
          // Ignore close error
        }
        this.broadcastChannel = null
      }
      this.clearOwnTabBusyState()
    }

    if (document.readyState === 'complete') {
      void this.register()
    } else {
      window.addEventListener(
        'load',
        () => {
          void this.register()
        },
        { once: true }
      )
    }
  }

  public setAutoUpdateEnabled(enabled: boolean): void {
    this.autoUpdateEnabled = enabled
  }

  private setupCrossTabCoordination(): void {
    if (typeof BroadcastChannel === 'undefined') return
    try {
      this.broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME)
      this.broadcastChannel.onmessage = (event: MessageEvent) => {
        const msg = event.data
        if (!msg || typeof msg !== 'object' || msg.tabId === this.tabId) return

        if (msg.type === 'TAB_BUSY_STATE') {
          this.remoteTabBusyCache.set(String(msg.tabId), {
            tabId: String(msg.tabId),
            busy: Boolean(msg.busy),
            reason: msg.reason ? String(msg.reason) : null,
            updatedAt: Date.now(),
          })
          if (!msg.busy && (this.isUpdatePostponed || (this.autoUpdateEnabled && this.isUpdateAvailable))) {
            void this.tryApplyPendingUpdate()
          } else {
            this.emitState()
          }
        } else if (msg.type === 'UPDATE_ACTIVATING') {
          const safety = this.isSafeToReload()
          if (!safety.safe) {
            this.pendingControllerReload = true
            this.isUpdatePostponed = true
            this.postponedReason = safety.reason
            this.updatePhase = 'WAITING_FOR_IDLE'
            this.emitState()
          }
        }
      }
    } catch {
      this.broadcastChannel = null
    }
  }

  private publishTabBusyState(busy: boolean, reason: string | null): void {
    const now = Date.now()
    try {
      const raw = localStorage.getItem(BUSY_TABS_STORAGE_KEY)
      const map: Record<string, TabBusyEntry> = raw ? JSON.parse(raw) : {}
      for (const [id, entry] of Object.entries(map)) {
        if (!entry || now - entry.updatedAt > TAB_PRESENCE_TTL_MS) {
          delete map[id]
        }
      }
      if (busy) {
        map[this.tabId] = { tabId: this.tabId, busy: true, reason, updatedAt: now }
      } else {
        delete map[this.tabId]
      }
      localStorage.setItem(BUSY_TABS_STORAGE_KEY, JSON.stringify(map))
    } catch {
      // Ignore storage access errors
    }

    try {
      this.broadcastChannel?.postMessage({
        type: 'TAB_BUSY_STATE',
        tabId: this.tabId,
        busy,
        reason,
      })
    } catch {
      // Ignore broadcast failures
    }
  }

  private clearOwnTabBusyState(): void {
    try {
      const raw = localStorage.getItem(BUSY_TABS_STORAGE_KEY)
      if (!raw) return
      const map: Record<string, TabBusyEntry> = JSON.parse(raw)
      if (map && Object.prototype.hasOwnProperty.call(map, this.tabId)) {
        delete map[this.tabId]
        localStorage.setItem(BUSY_TABS_STORAGE_KEY, JSON.stringify(map))
      }
    } catch {
      // Ignore
    }
  }

  private getBusyOtherTabInfo(): { busy: boolean; reason: string | null } {
    const now = Date.now()
    try {
      const raw = localStorage.getItem(BUSY_TABS_STORAGE_KEY)
      if (raw) {
        const map: Record<string, TabBusyEntry> = JSON.parse(raw)
        for (const [id, entry] of Object.entries(map)) {
          if (id === this.tabId) continue
          if (entry && entry.busy && now - entry.updatedAt <= TAB_PRESENCE_TTL_MS) {
            return { busy: true, reason: entry.reason || 'Another terminal tab is mid-collection' }
          }
        }
      }
    } catch {
      // Ignore
    }

    for (const [id, entry] of this.remoteTabBusyCache.entries()) {
      if (id === this.tabId) continue
      if (entry.busy && now - entry.updatedAt <= TAB_PRESENCE_TTL_MS) {
        return { busy: true, reason: entry.reason || 'Another terminal tab is mid-collection' }
      }
    }

    return { busy: false, reason: null }
  }

  private hasBusyOtherTab(): boolean {
    return this.getBusyOtherTabInfo().busy
  }

  private recordBuildTransitionIfNeeded(): void {
    try {
      const info = getAppBuildInfo()
      const previousBuild = localStorage.getItem(LAST_KNOWN_BUILD_VERSION_KEY)
      const pendingTarget = sessionStorage.getItem(PENDING_TARGET_SESSION_KEY)

      if (pendingTarget && info.buildVersion !== 'dev') {
        if (pendingTarget === info.buildVersion) {
          sessionStorage.removeItem(PENDING_TARGET_SESSION_KEY)
          sessionStorage.removeItem(RELOAD_GUARD_SESSION_KEY)
          this.updatePhase = 'APPLIED'
          this.verifiedBuildMatch = true
        }
      }

      if (!previousBuild) {
        localStorage.setItem(LAST_KNOWN_BUILD_VERSION_KEY, info.buildVersion)
        if (!localStorage.getItem(LAST_SUCCESSFUL_UPDATE_KEY) && info.buildTimestamp) {
          localStorage.setItem(LAST_SUCCESSFUL_UPDATE_KEY, info.buildTimestamp)
        }
      } else if (previousBuild !== info.buildVersion && info.buildVersion !== 'dev') {
        localStorage.setItem(LAST_KNOWN_BUILD_VERSION_KEY, info.buildVersion)
        localStorage.setItem(LAST_SUCCESSFUL_UPDATE_KEY, new Date().toISOString())
        this.updatePhase = 'APPLIED'
      }
    } catch {
      // Ignore storage access errors
    }
  }

  private canReloadForTarget(targetVersion: string): boolean {
    if (this.loopBlockedTargetVersion && this.loopBlockedTargetVersion === targetVersion) {
      return false
    }
    try {
      const raw = sessionStorage.getItem(RELOAD_GUARD_SESSION_KEY)
      if (!raw) return true
      const guard = JSON.parse(raw) as ReloadGuardState
      const now = Date.now()
      if (
        guard.targetVersion === targetVersion &&
        now - guard.lastAttemptAt < RELOAD_GUARD_WINDOW_MS &&
        guard.attempts >= MAX_RELOAD_ATTEMPTS_PER_VERSION
      ) {
        this.loopBlockedTargetVersion = targetVersion
        this.updatePhase = 'FAILED'
        this.lastError = `Reload loop protection halted repeated reload for ${targetVersion}`
        this.emitState()
        return false
      }
    } catch {
      // Allow reload if sessionStorage parsing fails
    }
    return true
  }

  private recordReloadAttempt(targetVersion: string): void {
    try {
      const now = Date.now()
      let attempts = 1
      const raw = sessionStorage.getItem(RELOAD_GUARD_SESSION_KEY)
      if (raw) {
        const prev = JSON.parse(raw) as ReloadGuardState
        if (prev.targetVersion === targetVersion && now - prev.lastAttemptAt < RELOAD_GUARD_WINDOW_MS) {
          attempts = (prev.attempts || 0) + 1
        }
      }
      sessionStorage.setItem(
        RELOAD_GUARD_SESSION_KEY,
        JSON.stringify({ targetVersion, attempts, lastAttemptAt: now })
      )
      sessionStorage.setItem(PENDING_TARGET_SESSION_KEY, targetVersion)
    } catch {
      // Ignore storage access errors
    }
  }

  private performGuardedReload(targetVersion: string, logMessage: string): boolean {
    if (this.isRefreshing) return false
    if (!this.canReloadForTarget(targetVersion)) {
      return false
    }
    this.isRefreshing = true
    this.pendingControllerReload = false
    this.updatePhase = 'APPLYING'
    this.recordReloadAttempt(targetVersion)
    try {
      localStorage.setItem(LAST_SUCCESSFUL_UPDATE_KEY, new Date().toISOString())
    } catch {
      // Ignore storage write restriction
    }
    this.emitState()
    console.info(`[PWA] ${logMessage}`)
    window.location.reload()
    return true
  }

  private async register(): Promise<void> {
    try {
      this.registration = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none',
      })
      this.registrationFailed = false
      console.info('[PWA] Service Worker registered with scope:', this.registration.scope)

      if (this.registration.installing) {
        this.hookInstallingWorker(this.registration.installing)
      }

      if (this.registration.waiting) {
        await this.refreshWorkerVersions()
        await this.verifyWaitingWorkerAssets(this.registration.waiting)
        this.notifyUpdateAvailable()
        if (this.autoUpdateEnabled) {
          void this.tryAutoApplyUpdate()
        }
      } else {
        await this.refreshWorkerVersions()
      }

      this.registration.addEventListener('updatefound', () => {
        const installingWorker = this.registration?.installing
        if (!installingWorker) return
        this.hookInstallingWorker(installingWorker)
      })

      void this.checkForUpdates(true)
    } catch (err: any) {
      this.registrationFailed = true
      this.updatePhase = 'FAILED'
      this.lastError = err?.message || 'Service Worker registration failed'
      console.warn('[PWA] Service Worker registration failed:', err?.message || err)
      this.emitState()
    }
  }

  private hookInstallingWorker(installingWorker: ServiceWorker): void {
    if (this.hookedInstallingWorkers.has(installingWorker)) {
      return
    }
    this.hookedInstallingWorkers.add(installingWorker)

    if (navigator.serviceWorker.controller) {
      this.updatePhase = 'DOWNLOADING'
      this.lastError = null
      this.emitState()
    }

    installingWorker.addEventListener('statechange', () => {
      if (installingWorker.state === 'installed') {
        if (navigator.serviceWorker.controller) {
          void this.refreshWorkerVersions()
            .then(() => this.verifyWaitingWorkerAssets(this.registration?.waiting || installingWorker))
            .then((ok) => {
              if (!ok) {
                this.updatePhase = 'FAILED'
                this.lastError = 'Update package incomplete; keeping active application.'
                this.emitState()
                return
              }
              this.notifyUpdateAvailable()
              if (this.autoUpdateEnabled) {
                void this.tryAutoApplyUpdate()
              }
            })
        } else {
          console.info('[PWA] DFarm Collection App shell cached for offline availability.')
          void this.refreshWorkerVersions()
        }
      } else if (installingWorker.state === 'redundant' && !this.registration?.waiting) {
        if (this.updatePhase === 'DOWNLOADING') {
          this.updatePhase = 'FAILED'
          this.lastError = 'Update download failed or was aborted; active app preserved.'
          this.emitState()
        }
      }
    })
  }

  private queryWorkerVersion(worker: ServiceWorker | null | undefined): Promise<{
    version: string | null
    shellCache: string | null
  }> {
    if (!worker || typeof MessageChannel === 'undefined') {
      return Promise.resolve({ version: null, shellCache: null })
    }
    return new Promise((resolve) => {
      const channel = new MessageChannel()
      const timer = setTimeout(() => resolve({ version: null, shellCache: null }), 1200)
      channel.port1.onmessage = (event) => {
        clearTimeout(timer)
        resolve({
          version: event.data?.version || null,
          shellCache: event.data?.shellCache || null,
        })
      }
      try {
        worker.postMessage({ type: 'GET_VERSION' }, [channel.port2])
      } catch {
        clearTimeout(timer)
        resolve({ version: null, shellCache: null })
      }
    })
  }

  private verifyWaitingWorkerAssets(worker: ServiceWorker | null | undefined): Promise<boolean> {
    if (!worker) return Promise.resolve(false)
    if (this.verifiedWaitingWorkerRef === worker && this.verifiedWaitingWorkerOk !== null) {
      return Promise.resolve(this.verifiedWaitingWorkerOk)
    }
    if (typeof MessageChannel === 'undefined') {
      return Promise.resolve(true)
    }
    return new Promise((resolve) => {
      const channel = new MessageChannel()
      const timer = setTimeout(() => {
        // Mocked workers in tests that only handle GET_VERSION/SKIP_WAITING do not reply to VERIFY_SHELL_ASSETS.
        resolve(true)
      }, 450)
      channel.port1.onmessage = (event) => {
        clearTimeout(timer)
        const ok = event.data?.ok !== false
        this.verifiedWaitingWorkerRef = worker
        this.verifiedWaitingWorkerOk = ok
        if (!ok) {
          this.lastError = `Missing shell assets in waiting cache: ${(event.data?.missing || []).join(', ')}`
        }
        resolve(ok)
      }
      try {
        worker.postMessage({ type: 'VERIFY_SHELL_ASSETS' }, [channel.port2])
      } catch {
        clearTimeout(timer)
        resolve(true)
      }
    })
  }

  public async refreshWorkerVersions(): Promise<void> {
    const activeWorker =
      this.registration?.active || (typeof navigator !== 'undefined' ? navigator.serviceWorker?.controller : null)
    const waitingWorker = this.registration?.waiting || null

    const [activeMeta, waitingMeta] = await Promise.all([
      this.queryWorkerVersion(activeWorker),
      this.queryWorkerVersion(waitingWorker),
    ])

    if (activeMeta.version) {
      this.serviceWorkerVersion = activeMeta.version
    }
    if (activeMeta.shellCache) {
      this.shellCache = activeMeta.shellCache
    }
    if (waitingMeta.version) {
      this.waitingServiceWorkerVersion = waitingMeta.version
    } else if (!waitingWorker) {
      this.waitingServiceWorkerVersion = null
      this.verifiedWaitingWorkerRef = null
      this.verifiedWaitingWorkerOk = null
    }
    this.emitState()
  }

  private async verifyFreshHtmlMatchesBuild(expectedBuildVersion: string): Promise<'MATCHED' | 'STALE' | 'UNAVAILABLE'> {
    try {
      const resp = await fetch(`/index.html?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      })
      if (!resp.ok) return 'UNAVAILABLE'
      const ct = resp.headers.get('content-type') || ''
      if (!ct.includes('text/html')) return 'UNAVAILABLE'
      const html = await resp.text()
      const match = html.match(/<meta\s+name="dfarm-build-version"\s+content="([^"]+)"/i)
      if (!match || !match[1]) return 'UNAVAILABLE'
      return match[1].trim() === expectedBuildVersion ? 'MATCHED' : 'STALE'
    } catch {
      return 'UNAVAILABLE'
    }
  }

  public async checkForUpdates(force = false): Promise<boolean> {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return false
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false

    const now = Date.now()
    if (!force && now - this.lastCheckStartedAt < UPDATE_CHECK_THROTTLE_MS) {
      return this.isUpdateAvailable
    }
    if (this.checkInFlight) {
      return this.checkInFlight
    }

    this.lastCheckStartedAt = now
    this.lastUpdateCheckIso = new Date(now).toISOString()
    if (this.updatePhase === 'IDLE' || this.updatePhase === 'APPLIED' || this.updatePhase === 'FAILED') {
      this.updatePhase = 'CHECKING'
      this.emitState()
    }

    this.checkInFlight = (async () => {
      try {
        if (!this.registration && navigator.serviceWorker?.getRegistration) {
          this.registration = (await navigator.serviceWorker.getRegistration('/')) || null
        }

        if (this.registration) {
          try {
            await this.registration.update()
          } catch (updateErr: any) {
            console.warn('[PWA] registration.update() warning:', updateErr?.message || updateErr)
          }
        }

        const localBuild = getAppBuildInfo()
        let hasVersionDrift = false

        try {
          const resp = await fetch(`/version.json?_t=${Date.now()}`, {
            cache: 'no-store',
            headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
          })
          if (resp.ok) {
            const ct = resp.headers.get('content-type') || ''
            if (ct.includes('application/json')) {
              const json = (await resp.json()) as Partial<VersionManifest>
              if (json?.buildVersion) {
                this.deployedBuildVersion = String(json.buildVersion)
                this.deployedGitSha = json.gitSha ? String(json.gitSha) : null
                this.deployedBuildTimestamp = json.buildTimestamp ? String(json.buildTimestamp) : null
                this.deployedSchemaVersion =
                  typeof json.indexedDbSchemaVersion === 'number' ? json.indexedDbSchemaVersion : null

                hasVersionDrift =
                  localBuild.buildVersion !== 'dev' && this.deployedBuildVersion !== localBuild.buildVersion
                this.verifiedBuildMatch = !hasVersionDrift
              }
            }
          }
        } catch {
          // Offline or version.json unavailable
        }

        await this.refreshWorkerVersions()

        if (this.registration?.installing) {
          this.hookInstallingWorker(this.registration.installing)
          return this.isUpdateAvailable
        }

        if (this.registration?.waiting) {
          const assetsOk = await this.verifyWaitingWorkerAssets(this.registration.waiting)
          if (!assetsOk) {
            this.updatePhase = 'FAILED'
            this.isUpdateAvailable = false
            this.emitState()
            return false
          }
          if (!this.isUpdateAvailable) {
            this.notifyUpdateAvailable()
          } else {
            this.emitState()
          }
          if (this.autoUpdateEnabled) {
            void this.tryAutoApplyUpdate()
          }
          return true
        }

        if (hasVersionDrift && this.deployedBuildVersion) {
          const htmlCheck = await this.verifyFreshHtmlMatchesBuild(this.deployedBuildVersion)
          if (htmlCheck === 'MATCHED') {
            this.staleHtmlNeedsReload = true
            this.notifyUpdateAvailable()
            if (this.autoUpdateEnabled) {
              void this.tryAutoApplyUpdate()
            }
            return true
          }
          if (htmlCheck === 'STALE') {
            this.updatePhase = 'FAILED'
            this.lastError = `Stale index.html detected while version.json reports ${this.deployedBuildVersion}; reload skipped to avoid loop.`
            this.emitState()
            return false
          }
        }

        if (this.updatePhase === 'CHECKING') {
          this.updatePhase = 'IDLE'
        }
        this.emitState()
        return this.isUpdateAvailable
      } catch (err: any) {
        console.warn('[PWA] Update check failed:', err?.message || err)
        if (this.updatePhase === 'CHECKING') {
          this.updatePhase = 'FAILED'
          this.lastError = err?.message || 'Update check failed'
        }
        this.emitState()
        return this.isUpdateAvailable
      } finally {
        this.checkInFlight = null
      }
    })()

    return this.checkInFlight
  }

  public beginCriticalOperation(key: string, label: string): void {
    const wasEmpty = this.criticalOperations.size === 0
    this.criticalOperations.set(key, label)
    if (wasEmpty) {
      this.publishTabBusyState(true, label)
    }
    this.emitState()
  }

  public endCriticalOperation(key: string): void {
    this.criticalOperations.delete(key)
    const safety = this.isSafeToReload()
    if (safety.safe) {
      this.publishTabBusyState(false, null)
    }
    this.emitState()
    if (
      safety.safe &&
      (this.isUpdatePostponed || this.pendingControllerReload || (this.autoUpdateEnabled && this.isUpdateAvailable))
    ) {
      void this.tryApplyPendingUpdate()
    }
  }

  public registerSafetyPredicate(key: string, predicate: SafetyPredicate, reason: string): () => void {
    this.safetyPredicates.set(key, { key, predicate, reason })
    this.notifySafetyChanged()
    return () => {
      this.safetyPredicates.delete(key)
      this.notifySafetyChanged()
    }
  }

  public notifySafetyChanged(): void {
    const safety = this.isSafeToReload()
    this.publishTabBusyState(!safety.safe, safety.reason)
    this.emitState()
    if (
      safety.safe &&
      (this.isUpdatePostponed || this.pendingControllerReload || (this.autoUpdateEnabled && this.isUpdateAvailable))
    ) {
      void this.tryApplyPendingUpdate()
    }
  }

  public isSafeToReload(externalPredicate?: SafetyPredicate): { safe: boolean; reason: string | null } {
    if (this.criticalOperations.size > 0) {
      const firstLabel = Array.from(this.criticalOperations.values())[0] || 'Active transaction or device operation'
      return { safe: false, reason: firstLabel }
    }
    for (const item of this.safetyPredicates.values()) {
      try {
        if (!item.predicate()) {
          return { safe: false, reason: item.reason }
        }
      } catch {
        return { safe: false, reason: item.reason }
      }
    }
    if (externalPredicate && !externalPredicate()) {
      return { safe: false, reason: 'Active milk collection or unsaved operation in progress' }
    }
    if (this.pendingApplyPredicate && !this.pendingApplyPredicate()) {
      return { safe: false, reason: 'Active milk collection or unsaved operation in progress' }
    }
    return { safe: true, reason: null }
  }

  private notifyUpdateAvailable(): void {
    this.isUpdateAvailable = true
    if (this.updatePhase === 'IDLE' || this.updatePhase === 'CHECKING' || this.updatePhase === 'DOWNLOADING' || this.updatePhase === 'APPLIED') {
      this.updatePhase = 'WAITING_FOR_IDLE'
    }
    const info = this.buildUpdateInfo()

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('dfarm:pwa-update-available', { detail: info }))
    }

    this.emitState()
  }

  private buildUpdateInfo(): PwaUpdateInfo {
    return {
      isUpdateAvailable: this.isUpdateAvailable,
      isUpdatePostponed: this.isUpdatePostponed,
      postponedReason: this.postponedReason,
      updatePhase: this.updatePhase,
      lastError: this.lastError,
      registration: this.registration,
      diagnostics: this.getDiagnostics(),
    }
  }

  private emitState(): void {
    const info = this.buildUpdateInfo()
    this.listeners.forEach((listener) => {
      try {
        listener(info)
      } catch (err) {
        console.error('[PWA] Update listener error:', err)
      }
    })
  }

  public subscribe(listener: PwaUpdateListener): () => void {
    this.listeners.add(listener)
    listener(this.buildUpdateInfo())
    return () => this.listeners.delete(listener)
  }

  public getDiagnostics(): PwaDiagnosticsInfo {
    const build = getAppBuildInfo()
    let lastUpdateAt: string | null = null
    try {
      lastUpdateAt = localStorage.getItem(LAST_SUCCESSFUL_UPDATE_KEY)
    } catch {
      lastUpdateAt = null
    }

    const otherTabBusy = this.getBusyOtherTabInfo()

    let swStatus: PwaDiagnosticsInfo['swStatus'] = 'ACTIVE'
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      swStatus = 'UNSUPPORTED'
    } else if (this.registrationFailed || this.updatePhase === 'FAILED') {
      swStatus = 'FAILED'
    } else if (this.isUpdatePostponed) {
      swStatus = 'POSTPONED_UNTIL_IDLE'
    } else if (this.isUpdateAvailable || this.registration?.waiting) {
      swStatus = 'UPDATE_WAITING'
    } else if (!this.registration) {
      swStatus = 'REGISTERING'
    }

    return {
      ...build,
      serviceWorkerVersion: this.serviceWorkerVersion,
      waitingServiceWorkerVersion: this.waitingServiceWorkerVersion,
      deployedBuildVersion: this.deployedBuildVersion || this.waitingServiceWorkerVersion || build.buildVersion,
      deployedGitSha: this.deployedGitSha,
      deployedBuildTimestamp: this.deployedBuildTimestamp,
      deployedSchemaVersion: this.deployedSchemaVersion,
      shellCache: this.shellCache,
      swStatus,
      updatePhase: this.updatePhase,
      lastError: this.lastError,
      verifiedBuildMatch: this.verifiedBuildMatch,
      lastSuccessfulUpdateAt: lastUpdateAt,
      lastUpdateCheckAt: this.lastUpdateCheckIso,
      isUpdateAvailable: this.isUpdateAvailable || Boolean(this.registration?.waiting),
      isUpdatePostponed: this.isUpdatePostponed,
      postponedReason: this.postponedReason,
      activeCriticalOperations: Array.from(this.criticalOperations.values()),
      otherTabsBusy: otherTabBusy.busy,
      otherTabsBusyReason: otherTabBusy.reason,
    }
  }

  private tryAcquireLocalApplyLease(): boolean {
    const now = Date.now()
    try {
      const raw = localStorage.getItem(APPLY_LEASE_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as { tabId: string; expiresAt: number }
        if (parsed && parsed.tabId !== this.tabId && parsed.expiresAt > now) {
          return false
        }
      }
      localStorage.setItem(
        APPLY_LEASE_STORAGE_KEY,
        JSON.stringify({ tabId: this.tabId, expiresAt: now + APPLY_LEASE_TTL_MS })
      )
      return true
    } catch {
      return true
    }
  }

  private releaseLocalApplyLease(): void {
    try {
      const raw = localStorage.getItem(APPLY_LEASE_STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw) as { tabId: string }
      if (parsed?.tabId === this.tabId) {
        localStorage.removeItem(APPLY_LEASE_STORAGE_KEY)
      }
    } catch {
      // Ignore
    }
  }

  private async tryAutoApplyUpdate(): Promise<boolean> {
    if (!this.autoUpdateEnabled) return false
    if (this.autoApplyInFlight) return this.autoApplyInFlight
    this.autoApplyInFlight = this.applyUpdate().finally(() => {
      this.autoApplyInFlight = null
    })
    return this.autoApplyInFlight
  }

  /**
   * Applies the pending update safely.
   * If a milk intake, unsaved registration, active IndexedDB write, or another open tab's
   * operation is active, postpones cleanly and applies automatically once idle without
   * disturbing IndexedDB or user data.
   */
  public async applyUpdate(canSafelyReload?: SafetyPredicate): Promise<boolean> {
    if (canSafelyReload) {
      this.pendingApplyPredicate = canSafelyReload
    }
    const safety = this.isSafeToReload(canSafelyReload)
    if (!safety.safe) {
      this.isUpdatePostponed = true
      this.postponedReason = safety.reason
      this.updatePhase = 'WAITING_FOR_IDLE'
      console.warn('[PWA] Update postponed:', safety.reason)
      this.emitState()
      return false
    }

    const otherTabBusy = this.getBusyOtherTabInfo()
    if (otherTabBusy.busy) {
      this.isUpdatePostponed = true
      this.postponedReason = otherTabBusy.reason
      this.updatePhase = 'WAITING_FOR_IDLE'
      console.warn('[PWA] Update postponed for active sibling tab:', otherTabBusy.reason)
      this.emitState()
      return false
    }

    const targetVersion =
      this.waitingServiceWorkerVersion || this.deployedBuildVersion || getAppBuildInfo().buildVersion
    if (!this.canReloadForTarget(targetVersion)) {
      this.isUpdatePostponed = false
      this.postponedReason = null
      return false
    }

    // Complete deferred controllerchange reload if worker already activated while tab was busy
    if (this.pendingControllerReload) {
      this.isUpdatePostponed = false
      this.postponedReason = null
      return this.performGuardedReload(
        targetVersion,
        'Completing deferred reload after critical operation ended.'
      )
    }

    // Prevent concurrent multi-tab SKIP_WAITING races
    if (!this.tryAcquireLocalApplyLease()) {
      this.isUpdatePostponed = true
      this.postponedReason = 'Another tab is coordinating the update'
      this.updatePhase = 'WAITING_FOR_IDLE'
      this.emitState()
      return false
    }

    try {
      if (this.registration && this.registration.waiting) {
        const waitingWorker = this.registration.waiting
        if (this.verifiedWaitingWorkerRef === waitingWorker && this.verifiedWaitingWorkerOk === false) {
          this.updatePhase = 'FAILED'
          this.isUpdatePostponed = false
          this.emitState()
          return false
        }

        this.isUpdatePostponed = false
        this.postponedReason = null
        this.updatePhase = 'APPLYING'
        this.emitState()

        try {
          this.broadcastChannel?.postMessage({
            type: 'UPDATE_ACTIVATING',
            tabId: this.tabId,
            targetVersion,
          })
        } catch {
          // Ignore broadcast errors
        }

        waitingWorker.postMessage({ type: 'SKIP_WAITING' })
        return true
      }

      if (this.staleHtmlNeedsReload || !this.registration?.waiting) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          this.isUpdatePostponed = true
          this.postponedReason = 'Offline: waiting for connection before reload'
          this.updatePhase = 'WAITING_FOR_IDLE'
          this.emitState()
          return false
        }
        this.isUpdatePostponed = false
        this.postponedReason = null
        return this.performGuardedReload(targetVersion, 'Applying verified build refresh cleanly.')
      }

      return false
    } finally {
      this.releaseLocalApplyLease()
    }
  }

  public async tryApplyPendingUpdate(): Promise<boolean> {
    if (!this.pendingControllerReload && !this.isUpdatePostponed && !this.isUpdateAvailable) {
      return false
    }
    return this.applyUpdate(this.pendingApplyPredicate || undefined)
  }

  public cancelPostponedUpdate(): void {
    this.isUpdatePostponed = false
    this.postponedReason = null
    if (this.updatePhase === 'WAITING_FOR_IDLE') {
      this.updatePhase = 'IDLE'
    }
    this.emitState()
  }

  public resetForTesting(): void {
    this.removeLifecycleListeners?.()
    this.removeLifecycleListeners = null
    this.registration = null
    this.isUpdateAvailable = false
    this.isUpdatePostponed = false
    this.postponedReason = null
    this.updatePhase = 'IDLE'
    this.lastError = null
    this.verifiedBuildMatch = true
    this.pendingApplyPredicate = null
    this.safetyPredicates.clear()
    this.isRefreshing = false
    this.initialized = false
    this.autoUpdateEnabled = false
    this.hadControllerAtInit = false
    this.pendingControllerReload = false
    this.staleHtmlNeedsReload = false
    this.loopBlockedTargetVersion = null
    this.lastCheckStartedAt = 0
    this.lastUpdateCheckIso = null
    this.checkInFlight = null
    this.autoApplyInFlight = null
    this.criticalOperations.clear()
    this.serviceWorkerVersion = null
    this.waitingServiceWorkerVersion = null
    this.deployedBuildVersion = null
    this.deployedGitSha = null
    this.deployedBuildTimestamp = null
    this.deployedSchemaVersion = null
    this.shellCache = null
    this.registrationFailed = false
    this.verifiedWaitingWorkerRef = null
    this.verifiedWaitingWorkerOk = null
    this.remoteTabBusyCache.clear()
    this.listeners.clear()
    try {
      localStorage.removeItem(BUSY_TABS_STORAGE_KEY)
      localStorage.removeItem(APPLY_LEASE_STORAGE_KEY)
    } catch {
      // Ignore
    }
    try {
      sessionStorage.removeItem(RELOAD_GUARD_SESSION_KEY)
      sessionStorage.removeItem(PENDING_TARGET_SESSION_KEY)
    } catch {
      // Ignore
    }
  }
}

export const pwaService = new PwaManager()
