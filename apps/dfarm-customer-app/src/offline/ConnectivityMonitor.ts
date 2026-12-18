export type ConnectivityStateListener = (online: boolean) => void;
export type AppForegroundListener = () => void;

export interface ConnectivityMonitorOptions {
  /** Optional active network probe (e.g. light `/health/live` ping on demand). */
  reachabilityProbe?: () => Promise<boolean>;
  /** Initial connectivity state; defaults cleanly from navigator.onLine when available. */
  initialOnline?: boolean;
  /** Disable React Native AppState / Web DOM listeners in pure headless unit tests if desired. */
  attachPlatformListeners?: boolean;
}

/**
 * Connectivity and app-lifecycle monitor for the offline synchronization engine.
 * Designed with zero busy-polling loops when offline; emits transitions cleanly.
 */
export class ConnectivityMonitor {
  private online: boolean;
  private readonly listeners = new Set<ConnectivityStateListener>();
  private readonly reconnectListeners = new Set<AppForegroundListener>();
  private readonly foregroundListeners = new Set<AppForegroundListener>();
  private readonly unsubscribers: Array<() => void> = [];
  private destroyed = false;

  constructor(private readonly options: ConnectivityMonitorOptions = {}) {
    if (typeof options.initialOnline === 'boolean') {
      this.online = options.initialOnline;
    } else if (
      typeof globalThis !== 'undefined' &&
      typeof (globalThis as any).navigator?.onLine === 'boolean'
    ) {
      this.online = Boolean((globalThis as any).navigator.onLine);
    } else {
      this.online = true;
    }

    if (options.attachPlatformListeners !== false) {
      this.attachDomListeners();
      this.attachReactNativeAppState();
    }
  }

  private attachDomListeners(): void {
    const win =
      typeof globalThis !== 'undefined' ? (globalThis as any).window : undefined;
    if (!win || typeof win.addEventListener !== 'function') return;

    const handleOnline = () => this.setOnline(true);
    const handleOffline = () => this.setOnline(false);
    const handleFocus = () => {
      if (this.online && !this.destroyed) {
        this.emitForeground();
      }
    };

    win.addEventListener('online', handleOnline);
    win.addEventListener('offline', handleOffline);
    win.addEventListener('focus', handleFocus);

    this.unsubscribers.push(() => {
      win.removeEventListener('online', handleOnline);
      win.removeEventListener('offline', handleOffline);
      win.removeEventListener('focus', handleFocus);
    });
  }

  private attachReactNativeAppState(): void {
    try {
      // Dynamic require keeps Node/Jest environments free of RN native bridge failures
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const rn = require('react-native');
      const appState = rn?.AppState;
      if (appState && typeof appState.addEventListener === 'function') {
        const sub = appState.addEventListener('change', (nextState: string) => {
          if (nextState === 'active' && !this.destroyed) {
            this.emitForeground();
          }
        });
        if (sub && typeof sub.remove === 'function') {
          this.unsubscribers.push(() => sub.remove());
        }
      }
    } catch {
      // Non-RN environment (pure Node tests) — DOM/explicit transitions apply instead.
    }
  }

  isOnline(): boolean {
    return this.online;
  }

  setOnline(nextOnline: boolean): void {
    if (this.destroyed) return;
    const prev = this.online;
    this.online = Boolean(nextOnline);
    if (prev !== this.online) {
      for (const listener of this.listeners) {
        listener(this.online);
      }
      if (!prev && this.online) {
        for (const listener of this.reconnectListeners) {
          listener();
        }
      }
    }
  }

  async verifyConnectivity(): Promise<boolean> {
    if (this.destroyed) return false;
    if (!this.options.reachabilityProbe) {
      return this.online;
    }
    try {
      const reachable = await this.options.reachabilityProbe();
      this.setOnline(reachable);
      return reachable;
    } catch {
      this.setOnline(false);
      return false;
    }
  }

  subscribeState(listener: ConnectivityStateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subscribeReconnect(listener: AppForegroundListener): () => void {
    this.reconnectListeners.add(listener);
    return () => this.reconnectListeners.delete(listener);
  }

  subscribeForeground(listener: AppForegroundListener): () => void {
    this.foregroundListeners.add(listener);
    return () => this.foregroundListeners.delete(listener);
  }

  emitForeground(): void {
    if (this.destroyed) return;
    for (const listener of this.foregroundListeners) {
      listener();
    }
  }

  destroy(): void {
    this.destroyed = true;
    while (this.unsubscribers.length > 0) {
      const unsub = this.unsubscribers.pop();
      try {
        unsub?.();
      } catch {
        // Ignore teardown noise
      }
    }
    this.listeners.clear();
    this.reconnectListeners.clear();
    this.foregroundListeners.clear();
  }
}
