// @vitest-environment jsdom
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { PwaManager, getAppBuildInfo } from '@/services/pwa-service'
import { LocalCollectionDB } from '@/services/local-storage'
import { DFARM_INDEXEDDB_SCHEMA_VERSION } from '@/config/pwa-constants'

function createMockServiceWorkerEnv(opts?: {
  initialController?: boolean
  waitingVersion?: string
  verifyAssetsOk?: boolean
  missingAssets?: string[]
}) {
  const controllerListeners = new Map<string, Set<Function>>()
  const regListeners = new Map<string, Set<Function>>()

  const waitingWorker: any = opts?.waitingVersion
    ? {
        state: 'installed',
        addEventListener: vi.fn(),
        postMessage: vi.fn((msg: any, ports?: MessagePort[]) => {
          if (msg?.type === 'GET_VERSION' && ports?.[0]) {
            ports[0].postMessage({
              version: opts.waitingVersion,
              shellCache: `dfarm-shell-${opts.waitingVersion}`,
            })
          }
          if (msg?.type === 'VERIFY_SHELL_ASSETS' && ports?.[0]) {
            ports[0].postMessage({
              ok: opts.verifyAssetsOk !== false,
              missing: opts.missingAssets || [],
              shellCache: `dfarm-shell-${opts.waitingVersion}`,
              version: opts.waitingVersion,
            })
          }
        }),
      }
    : null

  const activeWorker: any = {
    state: 'activated',
    postMessage: vi.fn((msg: any, ports?: MessagePort[]) => {
      if (msg?.type === 'GET_VERSION' && ports?.[0]) {
        ports[0].postMessage({
          version: 'v1.0.0-active',
          shellCache: 'dfarm-shell-v1.0.0-active',
        })
      }
    }),
  }

  const registration: any = {
    scope: '/',
    active: activeWorker,
    waiting: waitingWorker,
    installing: null,
    update: vi.fn(async () => {}),
    addEventListener: vi.fn((ev: string, fn: Function) => {
      if (!regListeners.has(ev)) regListeners.set(ev, new Set())
      regListeners.get(ev)!.add(fn)
    }),
  }

  const serviceWorkerApi: any = {
    controller: opts?.initialController !== false ? activeWorker : null,
    register: vi.fn(async () => registration),
    getRegistration: vi.fn(async () => registration),
    addEventListener: vi.fn((ev: string, fn: Function) => {
      if (!controllerListeners.has(ev)) controllerListeners.set(ev, new Set())
      controllerListeners.get(ev)!.add(fn)
    }),
    removeEventListener: vi.fn((ev: string, fn: Function) => {
      controllerListeners.get(ev)?.delete(fn)
    }),
    emitControllerChange: () => {
      controllerListeners.get('controllerchange')?.forEach((fn) => fn())
    },
  }

  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: serviceWorkerApi,
  })

  return { registration, waitingWorker, activeWorker, serviceWorkerApi, regListeners }
}

describe('DFarm PWA Safe Auto-Update & Build Identity Suite', () => {
  let originalFetch: typeof globalThis.fetch
  let originalLocation: Location
  let reloadMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    originalFetch = globalThis.fetch
    originalLocation = window.location
    reloadMock = vi.fn()
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        ...originalLocation,
        hostname: 'localhost',
        reload: reloadMock,
      },
    })
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    localStorage.clear()
    sessionStorage.clear()
  })

  afterEach(() => {
    cleanup()
    globalThis.fetch = originalFetch
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    })
    vi.restoreAllMocks()
  })

  it('verifies generated dist build identity parity across index.html, 200.html, version.json, sw.js, and _headers', () => {
    const appDir = path.resolve(__dirname, '../..')
    const distDir = path.resolve(appDir, 'dist')
    if (!fs.existsSync(distDir)) {
      return
    }

    const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf-8')
    const html200 = fs.readFileSync(path.join(distDir, '200.html'), 'utf-8')
    const versionJson = JSON.parse(fs.readFileSync(path.join(distDir, 'version.json'), 'utf-8'))
    const swJs = fs.readFileSync(path.join(distDir, 'sw.js'), 'utf-8')
    const headersTxt = fs.readFileSync(path.join(distDir, '_headers'), 'utf-8')

    expect(indexHtml).toBe(html200)
    expect(versionJson.buildVersion).toBeTruthy()
    expect(versionJson.gitSha).toBeTruthy()
    expect(versionJson.buildTimestamp).toBeTruthy()
    expect(versionJson.assetHash).toBeTruthy()
    expect(versionJson.indexedDbSchemaVersion).toBe(DFARM_INDEXEDDB_SCHEMA_VERSION)

    expect(indexHtml).toContain(`<meta name="dfarm-build-version" content="${versionJson.buildVersion}" />`)
    expect(indexHtml).toContain(`<meta name="dfarm-git-sha" content="${versionJson.gitSha}" />`)
    expect(indexHtml).toContain(`<meta name="dfarm-asset-hash" content="${versionJson.assetHash}" />`)
    expect(indexHtml).toContain(`<meta name="dfarm-schema-version" content="${DFARM_INDEXEDDB_SCHEMA_VERSION}" />`)

    expect(swJs).toContain(`const BUILD_VERSION = '${versionJson.buildVersion}';`)
    expect(swJs).toContain(`const BUILD_GIT_SHA = '${versionJson.gitSha}';`)
    expect(swJs).toContain(`const SCHEMA_VERSION = ${DFARM_INDEXEDDB_SCHEMA_VERSION};`)
    expect(swJs).not.toMatch(/__DFARM_[A-Z_]+__/)

    expect(headersTxt).toContain('/version.json')
    expect(headersTxt).toContain('/index.html')
    expect(headersTxt).toContain('/sw.js')
    expect(headersTxt).toContain('Cache-Control: no-cache, no-store, must-revalidate')
    expect(headersTxt).toContain('Cache-Control: public, max-age=31536000, immutable')
  })

  it('automatically applies waiting Service Worker without operator click when terminal is idle and reloads once on controllerchange', async () => {
    const manager = new PwaManager()
    const { waitingWorker, serviceWorkerApi } = createMockServiceWorkerEnv({
      initialController: true,
      waitingVersion: 'v1.0.0-new-build',
      verifyAssetsOk: true,
    })

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/version.json')) {
        return {
          ok: true,
          headers: { get: () => 'application/json' },
          json: async () => ({
            appVersion: '1.0.0',
            buildVersion: 'v1.0.0-new-build',
            gitSha: 'deadbeef',
            indexedDbSchemaVersion: DFARM_INDEXEDDB_SCHEMA_VERSION,
          }),
        } as any
      }
      return { ok: true, headers: { get: () => 'text/html' }, text: async () => '' } as any
    }) as any

    manager.init()

    await waitFor(() => {
      expect(serviceWorkerApi.register).toHaveBeenCalledWith('/sw.js', {
        scope: '/',
        updateViaCache: 'none',
      })
      expect(waitingWorker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    })

    serviceWorkerApi.emitControllerChange()
    serviceWorkerApi.emitControllerChange()
    expect(reloadMock).toHaveBeenCalledTimes(1)
    manager.resetForTesting()
  })

  it('does NOT force reload on first-ever Service Worker claim (initial install)', async () => {
    const manager = new PwaManager()
    const { serviceWorkerApi } = createMockServiceWorkerEnv({
      initialController: false,
    })

    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ buildVersion: getAppBuildInfo().buildVersion }),
    })) as any

    manager.init()
    await waitFor(() => {
      expect(serviceWorkerApi.register).toHaveBeenCalled()
    })

    serviceWorkerApi.emitControllerChange()
    expect(reloadMock).not.toHaveBeenCalled()
    manager.resetForTesting()
  })

  it('postpones auto-update during active milk collection / safety predicate and applies automatically when idle', async () => {
    const manager = new PwaManager()
    const { waitingWorker, serviceWorkerApi } = createMockServiceWorkerEnv({
      initialController: true,
      waitingVersion: 'v1.0.0-next',
      verifyAssetsOk: true,
    })

    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ buildVersion: 'v1.0.0-next', gitSha: 'cafebabe' }),
    })) as any

    let milkCollectionActive = true
    manager.registerSafetyPredicate(
      'milk-intake',
      () => !milkCollectionActive,
      'Milk measurement active'
    )

    manager.init()

    await waitFor(() => {
      expect(manager.getDiagnostics().swStatus).toBe('POSTPONED_UNTIL_IDLE')
    })
    expect(waitingWorker.postMessage).not.toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(reloadMock).not.toHaveBeenCalled()

    // Complete collection -> auto-update triggers automatically
    milkCollectionActive = false
    manager.notifySafetyChanged()

    await waitFor(() => {
      expect(waitingWorker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    })

    serviceWorkerApi.emitControllerChange()
    expect(reloadMock).toHaveBeenCalledTimes(1)
    manager.resetForTesting()
  })

  it('defers reload if controllerchange arrives mid-critical operation and reloads once operation ends', async () => {
    const manager = new PwaManager()
    const { serviceWorkerApi } = createMockServiceWorkerEnv({
      initialController: true,
    })

    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ buildVersion: 'v1.0.0-race' }),
    })) as any

    manager.init()
    await waitFor(() => expect(serviceWorkerApi.register).toHaveBeenCalled())

    manager.beginCriticalOperation('idb-save', 'Committing intake to IndexedDB')
    serviceWorkerApi.emitControllerChange()

    // Must NOT reload during active IndexedDB transaction
    expect(reloadMock).not.toHaveBeenCalled()
    expect(manager.getDiagnostics().swStatus).toBe('POSTPONED_UNTIL_IDLE')

    manager.endCriticalOperation('idb-save')
    await waitFor(() => {
      expect(reloadMock).toHaveBeenCalledTimes(1)
    })
    manager.resetForTesting()
  })

  it('aborts update activation if waiting Service Worker reports missing shell assets', async () => {
    const manager = new PwaManager()
    const { waitingWorker, serviceWorkerApi } = createMockServiceWorkerEnv({
      initialController: true,
      waitingVersion: 'v1.0.0-broken',
      verifyAssetsOk: false,
      missingAssets: ['/assets/index-missing.js'],
    })

    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ buildVersion: 'v1.0.0-broken' }),
    })) as any

    manager.init()

    await waitFor(() => {
      expect(serviceWorkerApi.register).toHaveBeenCalled()
      expect(manager.getDiagnostics().updatePhase).toBe('FAILED')
    })
    expect(waitingWorker.postMessage).not.toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(reloadMock).not.toHaveBeenCalled()
    manager.resetForTesting()
  })

  it('prevents activation while a sibling tab reports active collection in localStorage coordination registry', async () => {
    const manager = new PwaManager()
    const { waitingWorker } = createMockServiceWorkerEnv({
      initialController: true,
      waitingVersion: 'v1.0.0-multitab',
      verifyAssetsOk: true,
    })

    localStorage.setItem(
      'dfarm_pwa_busy_tabs_v1',
      JSON.stringify({
        'other-tab-99': {
          tabId: 'other-tab-99',
          busy: true,
          reason: 'Customer Suresh Patil loaded in Tab 2',
          updatedAt: Date.now(),
        },
      })
    )

    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ buildVersion: 'v1.0.0-multitab' }),
    })) as any

    manager.init()

    await waitFor(() => {
      const diag = manager.getDiagnostics()
      expect(diag.otherTabsBusy).toBe(true)
      expect(diag.swStatus).toBe('POSTPONED_UNTIL_IDLE')
    })
    expect(waitingWorker.postMessage).not.toHaveBeenCalledWith({ type: 'SKIP_WAITING' })

    // Clear sibling tab busy flag -> fires storage event -> this tab proceeds
    localStorage.setItem('dfarm_pwa_busy_tabs_v1', JSON.stringify({}))
    window.dispatchEvent(new StorageEvent('storage', { key: 'dfarm_pwa_busy_tabs_v1' }))

    await waitFor(() => {
      expect(waitingWorker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    })
    manager.resetForTesting()
  })

  it('blocks infinite reload loops when /version.json drifts against stale index.html or exceeds max attempts', async () => {
    const manager = new PwaManager()
    createMockServiceWorkerEnv({ initialController: true })

    // Simulate runtime build different from 'dev'
    const meta = document.createElement('meta')
    meta.name = 'dfarm-build-version'
    meta.content = 'v1.0.0-old-build'
    document.head.appendChild(meta)

    // Case 1: /version.json reports v2, but /index.html still returns v1 (CDN stale HTML) -> NO reload!
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/version.json')) {
        return {
          ok: true,
          headers: { get: () => 'application/json' },
          json: async () => ({ buildVersion: 'v2.0.0-new' }),
        } as any
      }
      return {
        ok: true,
        headers: { get: () => 'text/html' },
        text: async () => '<head><meta name="dfarm-build-version" content="v1.0.0-old-build" /></head>',
      } as any
    }) as any

    manager.init()
    await waitFor(() => {
      expect(manager.getDiagnostics().updatePhase).toBe('FAILED')
    })
    expect(reloadMock).not.toHaveBeenCalled()

    // Case 2: /index.html matches v2, but sessionStorage shows max attempts reached -> loop guard stops reload!
    sessionStorage.setItem(
      'dfarm_pwa_reload_guard_v1',
      JSON.stringify({
        targetVersion: 'v2.0.0-new',
        attempts: 2,
        lastAttemptAt: Date.now(),
      })
    )
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/version.json')) {
        return {
          ok: true,
          headers: { get: () => 'application/json' },
          json: async () => ({ buildVersion: 'v2.0.0-new' }),
        } as any
      }
      return {
        ok: true,
        headers: { get: () => 'text/html' },
        text: async () => '<head><meta name="dfarm-build-version" content="v2.0.0-new" /></head>',
      } as any
    }) as any

    await manager.checkForUpdates(true)
    expect(reloadMock).not.toHaveBeenCalled()
    expect(manager.getDiagnostics().updatePhase).toBe('FAILED')

    meta.remove()
    manager.resetForTesting()
  })

  it('never calls indexedDB.deleteDatabase during migration failure and marks status FAILED cleanly', async () => {
    const deleteDbSpy = vi.fn()
    const abortSpy = vi.fn()
    let txObj: any

    Object.defineProperty(window, 'indexedDB', {
      configurable: true,
      value: {
        deleteDatabase: deleteDbSpy,
        open: vi.fn(() => {
          const req: any = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null }
          queueMicrotask(() => {
            const fakeDb: any = {
              version: 5,
              objectStoreNames: { contains: () => true, length: 14 },
              close: vi.fn(),
            }
            txObj = {
              error: new Error('Simulated migration abort'),
              onabort: null,
              abort: () => {
                abortSpy()
                txObj.onabort?.()
              },
              objectStore: () => ({ put: vi.fn() }),
            }
            req.result = fakeDb
            req.transaction = txObj
            req.onupgradeneeded?.({ oldVersion: 4, target: req })
          })
          return req
        }),
      },
    })

    const testDb = new LocalCollectionDB({
      dbName: 'dfarm_test_fail_db',
      targetVersion: 5,
      extraMigrations: [
        {
          version: 5,
          name: 'failing_migration_step',
          up: () => {
            throw new Error('Simulated additive step error')
          },
        },
      ],
    })

    await expect(testDb.init()).rejects.toThrow(/Simulated/)
    expect(abortSpy).toHaveBeenCalled()
    expect(deleteDbSpy).not.toHaveBeenCalled()
    expect(testDb.getMigrationStatus().state).toBe('FAILED')
  })

  it('renders PwaDiagnosticsCard with schema version, update phase, and zero manual Update App button requirement', async () => {
    const { PwaDiagnosticsCard } = await import('@/components/diagnostics/PwaDiagnosticsCard')
    render(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(PwaDiagnosticsCard)
      )
    )

    expect(screen.getByText(/App Build & PWA Version Diagnostics/i)).toBeTruthy()
    expect(screen.getByText(new RegExp(`v${DFARM_INDEXEDDB_SCHEMA_VERSION}`))).toBeTruthy()
    expect(screen.getByText(/Automatic safe updates enabled/i)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Update App$/i })).toBeNull()
  })

  it('evaluates public/sw.js cleanly in dev server scope without ReferenceError or script evaluation failure', () => {
    const publicSwPath = path.resolve(__dirname, '../../public/sw.js')
    const swSource = fs.readFileSync(publicSwPath, 'utf-8')
    const events: string[] = []
    const mockSelf: any = {
      location: { origin: 'http://localhost:5175' },
      addEventListener: vi.fn((type: string) => events.push(type)),
      skipWaiting: vi.fn(),
      clients: { claim: vi.fn(async () => {}) },
    }
    const evaluator = new Function(
      'self',
      'caches',
      'fetch',
      'Request',
      'Response',
      'URL',
      'MessageChannel',
      swSource
    )
    expect(() =>
      evaluator(mockSelf, globalThis.caches, globalThis.fetch, globalThis.Request, globalThis.Response, URL, MessageChannel)
    ).not.toThrow()
    expect(events).toEqual(['install', 'activate', 'fetch', 'message'])
  })
})
