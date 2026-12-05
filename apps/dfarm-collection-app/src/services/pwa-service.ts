/**
 * DFarm PWA Service — Lifecycle, Update Detection, Safe Idle Updates & Diagnostics
 *
 * Guarantees:
 * - Registers only in secure contexts (HTTPS or localhost).
 * - Checks for updates on startup, window focus, visibility restoration, network return,
 *   and throttled active intervals.
 * - Never reloads mid-milk intake, during unsaved transactions, or active hardware/form saves.
 * - Preserves IndexedDB, pending queues, device credentials, offline leases, and biometrics.
 */

const LAST_SUCCESSFUL_UPDATE_KEY = 'dfarm_pwa_last_successful_update_at'
const LAST_KNOWN_BUILD_VERSION_KEY = 'dfarm_pwa_last_build_version'
const UPDATE_CHECK_THROTTLE_MS = 30_000
const PERIODIC_UPDATE_CHECK_MS = 5 * 60 * 1000

export interface PwaBuildInfo {
  appVersion: string
  buildVersion: string
  buildTimestamp: string | null
  gitSha: string | null
}

export interface PwaDiagnosticsInfo extends PwaBuildInfo {
  serviceWorkerVersion: string | null
  waitingServiceWorkerVersion: string | null
  deployedBuildVersion: string | null
  shellCache: string | null
  swStatus: 'UNSUPPORTED' | 'REGISTERING' | 'ACTIVE' | 'UPDATE_WAITING' | 'POSTPONED_UNTIL_IDLE' | 'FAILED'
  lastSuccessfulUpdateAt: string | null
  lastUpdateCheckAt: string | null
  isUpdateAvailable: boolean
  isUpdatePostponed: boolean
  postponedReason: string | null
  activeCriticalOperations: string[]
}

export interface PwaUpdateInfo {
  isUpdateAvailable: boolean
  isUpdatePostponed: boolean
  postponedReason: string | null
  registration: ServiceWorkerRegistration | null
  diagnostics: PwaDiagnosticsInfo
}

type PwaUpdateListener = (info: PwaUpdateInfo) => void
type SafetyPredicate = () => boolean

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

  return {
    appVersion: appVerFromDefine || readMetaContent('dfarm-app-version') || '1.0.0',
    buildVersion: buildVerFromDefine || readMetaContent('dfarm-build-version') || 'dev',
    buildTimestamp: buildTsFromDefine || readMetaContent('dfarm-build-timestamp') || null,
    gitSha: gitShaFromDefine || readMetaContent('dfarm-git-sha') || null,
  }
}

export class PwaManager {
  private registration: ServiceWorkerRegistration | null = null
  private isUpdateAvailable = false
  private isUpdatePostponed = false
  private postponedReason: string | null = null
  private pendingApplyPredicate: SafetyPredicate | null = null
  private listeners: Set<PwaUpdateListener> = new Set()
  private isRefreshing = false
  private initialized = false
  private lastCheckStartedAt = 0
  private lastUpdateCheckIso: string | null = null
  private checkInFlight: Promise<boolean> | null = null
  private periodicTimer: ReturnType<typeof setInterval> | null = null
  private criticalOperations: Map<string, string> = new Map()
  private serviceWorkerVersion: string | null = null
  private waitingServiceWorkerVersion: string | null = null
  private deployedBuildVersion: string | null = null
  private shellCache: string | null = null
  private registrationFailed = false
  private removeLifecycleListeners: (() => void) | null = null

  public init(): void {
    if (typeof window === 'undefined' || this.initialized) return
    this.initialized = true
    this.recordBuildTransitionIfNeeded()

    const isLocalhost =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname === '[::1]'

    if (!('serviceWorker' in navigator) || (!window.isSecureContext && !isLocalhost)) {
      console.info('[PWA] Service Worker registration skipped: insecure context or unsupported browser.')
      return
    }

    const onControllerChange = () => {
      if (this.isRefreshing) return
      this.isRefreshing = true
      try {
        localStorage.setItem(LAST_SUCCESSFUL_UPDATE_KEY, new Date().toISOString())
      } catch {
        // Ignore storage write restriction
      }
      console.info('[PWA] New Service Worker active; reloading application shell once.')
      window.location.reload()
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

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onOnline)

    this.periodicTimer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void this.checkForUpdates(false)
      }
    }, PERIODIC_UPDATE_CHECK_MS)

    this.removeLifecycleListeners = () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onOnline)
      if (this.periodicTimer) {
        clearInterval(this.periodicTimer)
        this.periodicTimer = null
      }
    }

    if (document.readyState === 'complete') {
      void this.register()
    } else {
      window.addEventListener('load', () => {
        void this.register()
      }, { once: true })
    }
  }

  private recordBuildTransitionIfNeeded(): void {
    try {
      const info = getAppBuildInfo()
      const previousBuild = localStorage.getItem(LAST_KNOWN_BUILD_VERSION_KEY)
      if (!previousBuild) {
        localStorage.setItem(LAST_KNOWN_BUILD_VERSION_KEY, info.buildVersion)
        if (!localStorage.getItem(LAST_SUCCESSFUL_UPDATE_KEY) && info.buildTimestamp) {
          localStorage.setItem(LAST_SUCCESSFUL_UPDATE_KEY, info.buildTimestamp)
        }
      } else if (previousBuild !== info.buildVersion && info.buildVersion !== 'dev') {
        localStorage.setItem(LAST_KNOWN_BUILD_VERSION_KEY, info.buildVersion)
        localStorage.setItem(LAST_SUCCESSFUL_UPDATE_KEY, new Date().toISOString())
      }
    } catch {
      // Ignore storage access errors
    }
  }

  private async register(): Promise<void> {
    try {
      this.registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      this.registrationFailed = false
      console.info('[PWA] Service Worker registered with scope:', this.registration.scope)

      if (this.registration.waiting) {
        await this.refreshWorkerVersions()
        this.notifyUpdateAvailable()
      } else {
        await this.refreshWorkerVersions()
      }

      this.registration.addEventListener('updatefound', () => {
        const installingWorker = this.registration?.installing
        if (!installingWorker) return

        installingWorker.addEventListener('statechange', () => {
          if (installingWorker.state === 'installed') {
            if (navigator.serviceWorker.controller) {
              void this.refreshWorkerVersions().finally(() => this.notifyUpdateAvailable())
            } else {
              console.info('[PWA] DFarm Collection App shell cached for offline availability.')
              void this.refreshWorkerVersions()
            }
          }
        })
      })

      // Trigger immediate startup update check against network
      void this.checkForUpdates(true)
    } catch (err: any) {
      this.registrationFailed = true
      console.warn('[PWA] Service Worker registration failed:', err?.message || err)
      this.emitState()
    }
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

  public async refreshWorkerVersions(): Promise<void> {
    const activeWorker = this.registration?.active || (typeof navigator !== 'undefined' ? navigator.serviceWorker?.controller : null)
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
    }
    this.emitState()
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

    this.checkInFlight = (async () => {
      try {
        if (!this.registration && navigator.serviceWorker?.getRegistration) {
          this.registration = (await navigator.serviceWorker.getRegistration('/')) || null
        }

        if (this.registration) {
          await this.registration.update()
        }

        // Also check network /version.json (no-store) for build drift detection
        try {
          const resp = await fetch('/version.json', { cache: 'no-store' })
          if (resp.ok) {
            const ct = resp.headers.get('content-type') || ''
            if (ct.includes('application/json')) {
              const json = await resp.json()
              if (json?.buildVersion) {
                this.deployedBuildVersion = String(json.buildVersion)
                const localBuild = getAppBuildInfo().buildVersion
                if (
                  localBuild !== 'dev' &&
                  this.deployedBuildVersion !== localBuild &&
                  this.registration?.waiting
                ) {
                  this.isUpdateAvailable = true
                }
              }
            }
          }
        } catch {
          // Offline or version.json unavailable
        }

        await this.refreshWorkerVersions()
        if (this.registration?.waiting && !this.isUpdateAvailable) {
          this.notifyUpdateAvailable()
        } else {
          this.emitState()
        }
        return this.isUpdateAvailable
      } catch (err: any) {
        console.warn('[PWA] Update check failed:', err?.message || err)
        this.emitState()
        return this.isUpdateAvailable
      } finally {
        this.checkInFlight = null
      }
    })()

    return this.checkInFlight
  }

  public beginCriticalOperation(key: string, label: string): void {
    this.criticalOperations.set(key, label)
    this.emitState()
  }

  public endCriticalOperation(key: string): void {
    this.criticalOperations.delete(key)
    this.emitState()
    if (this.criticalOperations.size === 0 && this.isUpdatePostponed) {
      void this.tryApplyPendingUpdate()
    }
  }

  public isSafeToReload(externalPredicate?: SafetyPredicate): { safe: boolean; reason: string | null } {
    if (this.criticalOperations.size > 0) {
      const firstLabel = Array.from(this.criticalOperations.values())[0] || 'Active transaction or device operation'
      return { safe: false, reason: firstLabel }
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

    let swStatus: PwaDiagnosticsInfo['swStatus'] = 'ACTIVE'
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      swStatus = 'UNSUPPORTED'
    } else if (this.registrationFailed) {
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
      shellCache: this.shellCache,
      swStatus,
      lastSuccessfulUpdateAt: lastUpdateAt,
      lastUpdateCheckAt: this.lastUpdateCheckIso,
      isUpdateAvailable: this.isUpdateAvailable || Boolean(this.registration?.waiting),
      isUpdatePostponed: this.isUpdatePostponed,
      postponedReason: this.postponedReason,
      activeCriticalOperations: Array.from(this.criticalOperations.values()),
    }
  }

  /**
   * Applies the pending update safely.
   * If a milk intake, unsaved registration, or device operation is active, postpones
   * cleanly and applies automatically once idle without disturbing IndexedDB or user data.
   */
  public async applyUpdate(canSafelyReload?: SafetyPredicate): Promise<boolean> {
    if (canSafelyReload) {
      this.pendingApplyPredicate = canSafelyReload
    }
    const safety = this.isSafeToReload(canSafelyReload)
    if (!safety.safe) {
      this.isUpdatePostponed = true
      this.postponedReason = safety.reason
      console.warn('[PWA] Update postponed:', safety.reason)
      this.emitState()
      return false
    }

    this.isUpdatePostponed = false
    this.postponedReason = null

    if (this.registration && this.registration.waiting) {
      this.registration.waiting.postMessage({ type: 'SKIP_WAITING' })
      return true
    }

    if (this.isRefreshing) return false
    this.isRefreshing = true
    try {
      localStorage.setItem(LAST_SUCCESSFUL_UPDATE_KEY, new Date().toISOString())
    } catch {
      // Ignore storage write restriction
    }
    window.location.reload()
    return true
  }

  public async tryApplyPendingUpdate(): Promise<boolean> {
    if (!this.isUpdatePostponed || !this.isUpdateAvailable) return false
    return this.applyUpdate(this.pendingApplyPredicate || undefined)
  }

  public cancelPostponedUpdate(): void {
    this.isUpdatePostponed = false
    this.postponedReason = null
    this.emitState()
  }

  public resetForTesting(): void {
    this.removeLifecycleListeners?.()
    this.removeLifecycleListeners = null
    this.registration = null
    this.isUpdateAvailable = false
    this.isUpdatePostponed = false
    this.postponedReason = null
    this.pendingApplyPredicate = null
    this.isRefreshing = false
    this.initialized = false
    this.lastCheckStartedAt = 0
    this.lastUpdateCheckIso = null
    this.checkInFlight = null
    this.criticalOperations.clear()
    this.serviceWorkerVersion = null
    this.waitingServiceWorkerVersion = null
    this.deployedBuildVersion = null
    this.shellCache = null
    this.registrationFailed = false
    this.listeners.clear()
  }
}

export const pwaService = new PwaManager()
