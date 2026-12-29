// DFarm Collection App — Automatic Network State Manager
// Accurately distinguishes browser connectivity, backend reachability, auth validity, and device status.
//
// States:
// 1. BROWSER_OFFLINE: navigator.onLine === false
// 2. BACKEND_UNREACHABLE: browser online, but backend HTTP/DNS fails or times out
// 3. ONLINE: backend reachable and operational
// 4. AUTH_EXPIRED: HTTP 401 received; operator reauthentication required
// 5. DEVICE_BLOCKED: HTTP 403 received with DEVICE_BLOCKED; station revoked

import type { NetworkStatus } from '@/types'
import { getApiBaseUrl, getStoredOperatorAuth } from '@/api/client'

export type NetworkChangeListener = (status: NetworkStatus) => void
export type NetworkRestoredListener = () => void

export class NetworkStateManager {
  private status: NetworkStatus = 'BACKEND_UNREACHABLE'
  private lastCheckedAt: number = 0
  private isChecking: boolean = false
  private inFlightProbe: Promise<NetworkStatus> | null = null
  private activeProbeController: AbortController | null = null
  private initialized: boolean = false
  private simulatedOffline: boolean = false
  private failureCount: number = 0
  private lastProbeError: string | null = null
  private statusListeners: Set<NetworkChangeListener> = new Set()
  private restoredListeners: Set<NetworkRestoredListener> = new Set()
  private debounceTimer: any = null
  private periodicTimer: any = null
  private initialProbeTimer: any = null
  private pendingForceProbe: boolean = false
  private minCheckIntervalMs: number = 10000 // Throttle frequent checks to protect kiosk network
  private pingTimeoutMs: number = 15000 // Allow Render TLS wake-up/latency spikes without aborting into proxy resets

  private readonly onWindowOnline = () => this.handleConnectivityEvent('online')
  private readonly onWindowOffline = () => this.handleConnectivityEvent('offline')
  private readonly onWindowFocus = () => this.handleVisibilityEvent('focus')
  private readonly onDocumentVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      this.handleVisibilityEvent('visible')
    }
  }

  constructor() {
    if (typeof window !== 'undefined') {
      // Never assume navigator.onLine === true means backend is reachable until verified.
      this.status = typeof navigator !== 'undefined' && !navigator.onLine ? 'BROWSER_OFFLINE' : 'BACKEND_UNREACHABLE'
    }
    if (typeof globalThis !== 'undefined') {
      ;(globalThis as any).__dfarmNetworkResultReporter = (
        statusCode: number,
        errorCode?: string | null
      ) => {
        this.reportApiResult(statusCode, errorCode)
      }
    }
  }

  public init(): void {
    if (typeof window === 'undefined' || this.initialized) return
    this.initialized = true

    // 1. Browser Connectivity Events (tracked references for exact cleanup)
    window.addEventListener('online', this.onWindowOnline)
    window.addEventListener('offline', this.onWindowOffline)

    // 2. Window Focus & Visibility Change Events
    window.addEventListener('focus', this.onWindowFocus)
    document.addEventListener('visibilitychange', this.onDocumentVisibilityChange)

    // 3. Throttled Periodic Reachability Probe while app is active
    this.schedulePeriodicProbe()

    // Initial verification probe without blocking UI
    if (this.initialProbeTimer) {
      clearTimeout(this.initialProbeTimer)
    }
    this.initialProbeTimer = setTimeout(() => {
      this.initialProbeTimer = null
      if (!this.initialized) return
      this.checkReachability(true).catch(() => {})
    }, 100)
  }

  public isSimulatedOffline(): boolean {
    return this.simulatedOffline
  }

  public setSimulatedOffline(offline: boolean): void {
    this.simulatedOffline = offline
    if (offline) {
      this.setStatus('BROWSER_OFFLINE')
      return
    }
    this.failureCount = 0
    this.checkReachability(true).catch(() => {})
  }

  public getLastProbeError(): string | null {
    return this.lastProbeError
  }

  private schedulePeriodicProbe(): void {
    if (this.periodicTimer) {
      clearTimeout(this.periodicTimer)
      this.periodicTimer = null
    }
    if (typeof window === 'undefined' || !this.initialized) return
    const delayMs =
      this.status === 'ONLINE'
        ? 60_000
        : Math.min(60_000, 10_000 * Math.pow(2, Math.min(this.failureCount, 3)))
    this.periodicTimer = setTimeout(() => {
      this.periodicTimer = null
      if (!this.initialized) return
      if (
        !this.simulatedOffline &&
        (typeof document === 'undefined' || document.visibilityState === 'visible') &&
        (typeof navigator === 'undefined' || navigator.onLine)
      ) {
        this.checkReachability(true).catch(() => {})
      } else {
        this.schedulePeriodicProbe()
      }
    }, delayMs)
  }

  public getStatus(): NetworkStatus {
    return this.status
  }

  public isOnline(): boolean {
    return this.status === 'ONLINE'
  }

  public isBrowserOnline(): boolean {
    return typeof navigator !== 'undefined' ? navigator.onLine : true
  }

  public subscribeStatus(listener: NetworkChangeListener): () => void {
    this.statusListeners.add(listener)
    listener(this.status)
    return () => this.statusListeners.delete(listener)
  }

  public subscribeRestored(listener: NetworkRestoredListener): () => void {
    this.restoredListeners.add(listener)
    return () => this.restoredListeners.delete(listener)
  }

  public destroy(): void {
    this.initialized = false
    this.pendingForceProbe = false
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onWindowOnline)
      window.removeEventListener('offline', this.onWindowOffline)
      window.removeEventListener('focus', this.onWindowFocus)
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onDocumentVisibilityChange)
    }
    if (this.initialProbeTimer) {
      clearTimeout(this.initialProbeTimer)
      this.initialProbeTimer = null
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
    if (this.periodicTimer) {
      clearTimeout(this.periodicTimer)
      this.periodicTimer = null
    }
    if (this.activeProbeController) {
      try {
        this.activeProbeController.abort()
      } catch {}
      this.activeProbeController = null
    }
    this.inFlightProbe = null
    this.isChecking = false
    this.statusListeners.clear()
    this.restoredListeners.clear()
  }

  public isInitialized(): boolean {
    return this.initialized
  }

  public setStatus(newStatus: NetworkStatus): void {
    const previous = this.status
    this.status = newStatus
    if (newStatus === 'ONLINE') {
      this.failureCount = 0
      this.lastProbeError = null
    } else if (newStatus === 'BACKEND_UNREACHABLE') {
      this.failureCount = Math.min(this.failureCount + 1, 6)
    }
    if (this.initialized && (previous !== newStatus || !this.periodicTimer)) {
      this.schedulePeriodicProbe()
    }

    if (previous !== newStatus) {
      console.info(`[NetworkManager] State changed: ${previous} -> ${newStatus}`)
      this.statusListeners.forEach((listener) => {
        try {
          listener(newStatus)
        } catch (err) {
          console.warn('[NetworkManager] Error in status listener:', err)
        }
      })

      // When transitioning from an offline/unreachable/expired state to ONLINE, trigger recovery
      if (
        newStatus === 'ONLINE' &&
        (previous === 'BROWSER_OFFLINE' || previous === 'BACKEND_UNREACHABLE' || previous === 'AUTH_EXPIRED')
      ) {
        console.info('[NetworkManager] Network connectivity restored. Triggering sync recovery listeners.')
        this.restoredListeners.forEach((listener) => {
          try {
            listener()
          } catch (err) {
            console.warn('[NetworkManager] Error in restored listener:', err)
          }
        })
      }
    }
  }

  /**
   * Manually reports a backend response status code from API operations
   * to immediately update network state without redundant ping requests.
   */
  public reportApiResult(statusCode: number, errorCode?: string | null): void {
    if (statusCode === 401) {
      this.setStatus('AUTH_EXPIRED')
    } else if (statusCode === 403 && errorCode === 'DEVICE_BLOCKED') {
      this.setStatus('DEVICE_BLOCKED')
    } else if (statusCode === 0 || (statusCode >= 500 && statusCode <= 504)) {
      this.setStatus(
        typeof navigator !== 'undefined' && !navigator.onLine ? 'BROWSER_OFFLINE' : 'BACKEND_UNREACHABLE'
      )
    } else if (statusCode >= 200 && statusCode < 400) {
      if (this.status !== 'ONLINE') {
        this.setStatus('ONLINE')
      }
    }
  }

  /**
   * Probes backend health with a lightweight request.
   * Throttled by default to avoid excessive network overhead.
   */
  public async checkReachability(force: boolean = false): Promise<NetworkStatus> {
    if (this.simulatedOffline) {
      this.setStatus('BROWSER_OFFLINE')
      return 'BROWSER_OFFLINE'
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.setStatus('BROWSER_OFFLINE')
      return 'BROWSER_OFFLINE'
    }

    // Deduplicate concurrent health probes (including concurrent forced probes)
    if (this.inFlightProbe) {
      return this.inFlightProbe
    }

    const now = Date.now()
    if (!force && this.isChecking) {
      return this.status
    }
    if (!force && now - this.lastCheckedAt < this.minCheckIntervalMs) {
      return this.status
    }

    this.isChecking = true
    this.lastCheckedAt = now

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    this.activeProbeController = controller
    const timeoutId = controller
      ? setTimeout(() => controller.abort(), this.pingTimeoutMs)
      : null

    const probePromise = (async (): Promise<NetworkStatus> => {
      try {
        const baseUrl = getApiBaseUrl()
        const { token, dairyId } = getStoredOperatorAuth()

        const headers: Record<string, string> = {
          'Accept': 'application/json',
        }
        if (token) headers['Authorization'] = `Bearer ${token}`
        if (dairyId) headers['X-Dairy-Tenant-Id'] = dairyId

        // Ping canonical backend health endpoint (avoid treating SPA HTML fallback 200 as backend)
        const response = await fetch(`${baseUrl}/health/live`, {
          method: 'GET',
          cache: 'no-store',
          headers,
          signal: controller ? controller.signal : undefined,
        }).catch(async () => {
          if (controller?.signal.aborted) {
            throw new DOMException('Aborted', 'AbortError')
          }
          return fetch(`${baseUrl}/auth/health`, {
            method: 'GET',
            cache: 'no-store',
            headers,
            signal: controller ? controller.signal : undefined,
          }).catch(async () => {
            if (controller?.signal.aborted) {
              throw new DOMException('Aborted', 'AbortError')
            }
            return fetch(`${baseUrl}/health`, {
              method: 'GET',
              cache: 'no-store',
              headers,
              signal: controller ? controller.signal : undefined,
            })
          })
        })

        if (timeoutId) clearTimeout(timeoutId)

        if (response.status === 401) {
          this.lastProbeError = 'Operator authentication expired'
          this.setStatus('AUTH_EXPIRED')
          return 'AUTH_EXPIRED'
        }

        if (response.status === 403) {
          try {
            const body = await response.json()
            if (body.errorCode === 'DEVICE_BLOCKED' || body.error?.includes('BLOCKED')) {
              this.lastProbeError = body.error || 'Device blocked'
              this.setStatus('DEVICE_BLOCKED')
              return 'DEVICE_BLOCKED'
            }
          } catch {}
        }

        const contentType = response.headers?.get('content-type') || ''
        const isHtmlSpaFallback = contentType.includes('text/html')

        if (response.ok && !isHtmlSpaFallback) {
          this.lastProbeError = null
          this.setStatus('ONLINE')
          return 'ONLINE'
        }

        this.lastProbeError = isHtmlSpaFallback
          ? 'Health probe hit HTML fallback instead of backend JSON API'
          : `HTTP ${response.status} from backend health endpoint`
        this.setStatus('BACKEND_UNREACHABLE')
        return 'BACKEND_UNREACHABLE'
      } catch (err: any) {
        if (timeoutId) clearTimeout(timeoutId)
        if (!this.initialized && controller?.signal.aborted) {
          return this.status
        }
        this.lastProbeError = err?.message || 'Backend probe failed'
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          this.setStatus('BROWSER_OFFLINE')
          return 'BROWSER_OFFLINE'
        }

        this.setStatus('BACKEND_UNREACHABLE')
        return 'BACKEND_UNREACHABLE'
      } finally {
        if (timeoutId) clearTimeout(timeoutId)
        this.isChecking = false
        if (this.activeProbeController === controller) {
          this.activeProbeController = null
        }
        this.inFlightProbe = null
      }
    })()

    this.inFlightProbe = probePromise
    return probePromise
  }

  private handleConnectivityEvent(type: 'online' | 'offline'): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }

    if (type === 'offline') {
      this.pendingForceProbe = false
      this.setStatus('BROWSER_OFFLINE')
      return
    }

    this.pendingForceProbe = true
    // Debounce network recovery to let interface route settle
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null
      const shouldForce = this.pendingForceProbe
      this.pendingForceProbe = false
      if (!this.initialized) return
      this.checkReachability(shouldForce).catch(() => {})
    }, 1500)
  }

  private handleVisibilityEvent(_source: string): void {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    if (this.debounceTimer) clearTimeout(this.debounceTimer)

    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null
      const shouldForce = this.pendingForceProbe
      this.pendingForceProbe = false
      if (!this.initialized) return
      this.checkReachability(shouldForce).catch(() => {})
    }, 1000)
  }
}

export const networkManager = new NetworkStateManager()
