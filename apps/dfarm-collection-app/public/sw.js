/**
 * DFarm Smart Dairy Collection Terminal — Production Service Worker
 * Architecture:
 * - Atomic App Shell Precaching: Fails install if core HTML/JS/CSS/manifest assets cannot be verified,
 *   keeping the previous working Service Worker & cache intact on incomplete/failed network downloads.
 * - Hashed Build Assets: Version-scoped Cache-First (dfarm-shell-*, dfarm-runtime-*)
 * - Large WASM/ONNX Assets: Persistent Dedicated Cache (dfarm-wasm-models-v1), preserved across UI updates
 * - Navigation: Network-First (no-store) with Offline App-Shell Fallback
 * - API Endpoints (/api/), /version.json, /sw.js: Strict Network-Only
 * - Safe Cache Management: Only purges obsolete dfarm-shell-* and dfarm-runtime-* caches;
 *   never purges dfarm-wasm-models-*, foreign caches, or IndexedDB.
 */

// Placeholders injected by Vite build plugin
const BUILD_VERSION = '__DFARM_BUILD_VERSION__';
const APP_VERSION = '__DFARM_APP_VERSION__';
const BUILD_TIMESTAMP = '__DFARM_BUILD_TIMESTAMP__';
const BUILD_GIT_SHA = '__DFARM_GIT_SHA__';
const ASSET_HASH = '__DFARM_ASSET_HASH__';
const SCHEMA_VERSION = Number('__DFARM_SCHEMA_VERSION__') || 0;
const DEV_SERVER_RUNTIME = false;
const INJECTED_ASSETS_RAW = '__DFARM_PRECACHE_ASSETS__';
const INJECTED_ASSETS = Array.isArray(INJECTED_ASSETS_RAW) ? INJECTED_ASSETS_RAW : [];
const IS_DEV_RUNTIME = DEV_SERVER_RUNTIME === true || BUILD_VERSION.startsWith('__DFARM');

const CACHE_SHELL_PREFIX = 'dfarm-shell-';
const CACHE_RUNTIME_PREFIX = 'dfarm-runtime-';
const CACHE_WASM_PREFIX = 'dfarm-wasm-models-';

const SHELL_CACHE = `${CACHE_SHELL_PREFIX}${BUILD_VERSION}`;
const RUNTIME_CACHE = `${CACHE_RUNTIME_PREFIX}${BUILD_VERSION}`;
const WASM_CACHE = `${CACHE_WASM_PREFIX}v1`;

const MODEL_AND_WASM_PRECACHE = [
  '/models/face_detection_yunet_2023mar.onnx',
  '/models/face_recognition_sface_2021dec_int8.onnx',
  '/ort-wasm-simd-threaded.wasm',
  '/ort-wasm-simd-threaded.mjs',
  '/ort-wasm-simd-threaded.jspi.wasm',
  '/ort-wasm-simd-threaded.jspi.mjs',
];

const CORE_HTML_AND_MANIFEST = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
];

const OPTIONAL_BRANDING_ASSETS = [
  '/favicon.png',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  '/logo-transparent.png',
];

const CORE_REQUIRED_ASSETS = Array.from(
  new Set([
    ...CORE_HTML_AND_MANIFEST,
    ...(Array.isArray(INJECTED_ASSETS) ? INJECTED_ASSETS : []),
  ])
);

function isResponseValidForAsset(assetPath, response) {
  if (!response || !response.ok || response.status !== 200) {
    return false;
  }
  const ct = (response.headers.get('content-type') || '').toLowerCase();
  const cleanPath = assetPath.split('?')[0].toLowerCase();

  if (cleanPath === '/' || cleanPath.endsWith('.html')) {
    return !ct || ct.includes('text/html');
  }
  if (cleanPath.endsWith('.js') || cleanPath.endsWith('.mjs')) {
    if (ct.includes('text/html')) return false;
    return !ct || ct.includes('javascript') || ct.includes('ecmascript') || ct.includes('octet-stream');
  }
  if (cleanPath.endsWith('.css')) {
    if (ct.includes('text/html')) return false;
    return !ct || ct.includes('text/css');
  }
  if (cleanPath.endsWith('.webmanifest') || cleanPath.endsWith('.json')) {
    if (ct.includes('text/html')) return false;
    return !ct || ct.includes('json') || ct.includes('manifest');
  }
  return !ct.includes('text/html');
}

async function fetchAndVerifyAsset(assetPath) {
  const req = new Request(assetPath, { cache: 'reload' });
  const response = await fetch(req);
  if (!isResponseValidForAsset(assetPath, response)) {
    const ct = response?.headers?.get('content-type') || 'unknown';
    throw new Error(`Invalid asset response for ${assetPath} (status=${response?.status}, content-type=${ct})`);
  }
  return response;
}

// 1. Install Event: Atomically download & verify core app shell BEFORE waiting/activating.
// Do NOT call self.skipWaiting() unconditionally here — client safe-update coordinator controls activation.
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const [shellCache, wasmCache] = await Promise.all([
        caches.open(SHELL_CACHE),
        caches.open(WASM_CACHE),
      ]);

      if (IS_DEV_RUNTIME) {
        for (const asset of CORE_HTML_AND_MANIFEST) {
          try {
            const response = await fetchAndVerifyAsset(asset);
            await shellCache.put(asset, response);
          } catch {
            // Dev server transforms may differ before bundling; keep SW active smoothly
          }
        }
        return;
      }

      // Required core shell assets MUST all succeed so an incomplete update NEVER replaces a working app.
      for (const asset of CORE_REQUIRED_ASSETS) {
        const response = await fetchAndVerifyAsset(asset);
        await shellCache.put(asset, response);
      }

      // Branding icons are best-effort
      for (const brandingAsset of OPTIONAL_BRANDING_ASSETS) {
        try {
          const response = await fetchAndVerifyAsset(brandingAsset);
          await shellCache.put(brandingAsset, response);
        } catch (err) {
          console.warn(`[DFarm SW] Optional branding asset skipped (${brandingAsset}):`, err?.message || err);
        }
      }

      // Biometric ONNX models & ORT WASM: keep existing persistent cache intact if already cached
      for (const modelAsset of MODEL_AND_WASM_PRECACHE) {
        try {
          const existing = await wasmCache.match(modelAsset);
          if (!existing) {
            const response = await fetchAndVerifyAsset(modelAsset);
            await wasmCache.put(modelAsset, response);
          }
        } catch (err) {
          console.warn(`[DFarm SW] Non-fatal model/wasm precache failure for ${modelAsset}:`, err?.message || err);
        }
      }
    })().catch(async (fatalErr) => {
      console.error('[DFarm SW] Install aborted due to incomplete core shell download:', fatalErr?.message || fatalErr);
      try {
        await caches.delete(SHELL_CACHE);
      } catch {
        // Ignore cleanup failure
      }
      throw fatalErr;
    })
  );
});

// 2. Activate Event: Safe Cache Invalidation (Strictly obsolete shell/runtime caches; preserves biometric models)
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const validCaches = new Set([SHELL_CACHE, RUNTIME_CACHE, WASM_CACHE]);

      await Promise.all(
        keys.map((key) => {
          if (
            (key.startsWith(CACHE_SHELL_PREFIX) || key.startsWith(CACHE_RUNTIME_PREFIX)) &&
            !validCaches.has(key)
          ) {
            console.info(`[DFarm SW] Purging obsolete cache: ${key}`);
            return caches.delete(key);
          }
          return Promise.resolve();
        })
      );

      await self.clients.claim();
    })()
  );
});

// 3. Fetch Event: Multi-tiered Routing Strategy
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  if (!url.protocol.startsWith('http')) return;

  // A. API, Version Metadata, Service Worker Script, Vite Dev HMR & Auth Requests: STRICT NETWORK-ONLY
  if (
    IS_DEV_RUNTIME ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/') ||
    url.searchParams.has('t') ||
    url.searchParams.has('v') ||
    url.searchParams.has('import') ||
    url.pathname.startsWith('/api/') ||
    url.pathname === '/api' ||
    url.pathname.startsWith('/api?') ||
    url.pathname === '/version.json' ||
    url.pathname === '/sw.js' ||
    req.method !== 'GET' ||
    req.headers.has('Authorization') ||
    url.port === '4000' ||
    url.hostname.includes('render.com') ||
    url.hostname.includes('supabase.co')
  ) {
    return;
  }

  // A2. Cross-Origin Safety
  if (url.origin !== self.location.origin && !url.pathname.endsWith('.wasm') && !url.pathname.endsWith('.onnx')) {
    return;
  }

  // B. WebAssembly, ORT ESM loaders, and ONNX Model Files: Persistent Biometric Cache
  if (
    url.pathname.endsWith('.wasm') ||
    url.pathname.endsWith('.onnx') ||
    (url.pathname.startsWith('/ort-wasm') && url.pathname.endsWith('.mjs'))
  ) {
    event.respondWith(
      (async () => {
        if (req.headers.has('Range')) {
          return fetch(req);
        }

        const wasmCache = await caches.open(WASM_CACHE);
        const cached =
          (await wasmCache.match(req, { ignoreSearch: true })) ||
          (await wasmCache.match(url.pathname));
        if (cached) return cached;

        try {
          const response = await fetch(req);
          if (isResponseValidForAsset(url.pathname, response)) {
            try {
              await wasmCache.put(url.pathname, response.clone());
            } catch (cacheErr) {
              if (cacheErr && cacheErr.name === 'QuotaExceededError') {
                console.warn(`[DFarm SW] Storage QuotaExceededError caching WASM/model asset: ${url.pathname}`);
              } else {
                console.warn(`[DFarm SW] Failed to cache WASM/model asset: ${cacheErr?.message || cacheErr}`);
              }
            }
          }
          return response;
        } catch (err) {
          if (cached) return cached;
          throw err;
        }
      })()
    );
    return;
  }

  // C. HTML Navigation Requests: Network-First (bypassing HTTP cache) with Offline App-Shell Fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(req.url, {
            method: 'GET',
            cache: 'no-store',
            credentials: 'same-origin',
            headers: {
              Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              'Cache-Control': 'no-cache',
            },
            redirect: 'follow',
          });
          if (networkResponse.ok && isResponseValidForAsset('/index.html', networkResponse)) {
            let responseToReturn = networkResponse;
            if (networkResponse.redirected) {
              const body = await networkResponse.clone().arrayBuffer();
              responseToReturn = new Response(body, {
                status: networkResponse.status,
                statusText: networkResponse.statusText,
                headers: networkResponse.headers,
              });
            }
            const cache = await caches.open(SHELL_CACHE);
            cache.put('/index.html', responseToReturn.clone()).catch(() => {});
            cache.put('/', responseToReturn.clone()).catch(() => {});
            return responseToReturn;
          }
        } catch {
          // Network failed or offline: fall back to cached App Shell
        }

        const cache = await caches.open(SHELL_CACHE);
        const cachedShell = (await cache.match('/index.html')) || (await cache.match('/'));
        if (cachedShell) {
          return cachedShell;
        }

        return new Response('DFarm Collection App is offline. Please reconnect to load the application.', {
          status: 503,
          statusText: 'Service Unavailable',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      })()
    );
    return;
  }

  // D. Hashed JavaScript and CSS Bundles: Version-Scoped Cache-First
  if (url.pathname.startsWith('/assets/') && (url.pathname.endsWith('.js') || url.pathname.endsWith('.css'))) {
    event.respondWith(
      (async () => {
        const [shellCache, runtimeCache] = await Promise.all([
          caches.open(SHELL_CACHE),
          caches.open(RUNTIME_CACHE),
        ]);
        const cached =
          (await shellCache.match(req)) ||
          (await shellCache.match(url.pathname)) ||
          (await runtimeCache.match(req)) ||
          (await runtimeCache.match(url.pathname));
        if (cached) return cached;

        try {
          const networkResponse = await fetch(req);
          if (isResponseValidForAsset(url.pathname, networkResponse)) {
            runtimeCache.put(req, networkResponse.clone()).catch(() => {});
          }
          return networkResponse;
        } catch (err) {
          if (cached) return cached;
          throw err;
        }
      })()
    );
    return;
  }

  // E. Static Assets (Icons, Images, Manifest): Version-Scoped Stale-While-Revalidate
  event.respondWith(
    (async () => {
      const [shellCache, runtimeCache] = await Promise.all([
        caches.open(SHELL_CACHE),
        caches.open(RUNTIME_CACHE),
      ]);
      const cached =
        (await shellCache.match(req)) ||
        (await shellCache.match(url.pathname)) ||
        (await runtimeCache.match(req)) ||
        (await runtimeCache.match(url.pathname));

      const fetchPromise = fetch(req)
        .then(async (networkResponse) => {
          if (isResponseValidForAsset(url.pathname, networkResponse)) {
            runtimeCache.put(req, networkResponse.clone()).catch(() => {});
          }
          return networkResponse;
        })
        .catch(() => null);

      return cached || (await fetchPromise) || new Response(null, { status: 404 });
    })()
  );
});

// 4. Message Event: Safe Skip Waiting, Asset Verification, and Lifecycle Metadata
self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (event.data.type === 'SKIP_WAITING') {
    console.info('[DFarm SW] skipWaiting requested by safe-update coordinator');
    self.skipWaiting();
  }

  if (event.data.type === 'GET_VERSION') {
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({
        version: BUILD_VERSION,
        buildId: BUILD_VERSION,
        appVersion: APP_VERSION,
        buildTimestamp: BUILD_TIMESTAMP,
        gitSha: BUILD_GIT_SHA,
        assetHash: ASSET_HASH,
        schemaVersion: SCHEMA_VERSION,
        shellCache: SHELL_CACHE,
        runtimeCache: RUNTIME_CACHE,
        wasmCache: WASM_CACHE,
        precacheAssetsCount: CORE_REQUIRED_ASSETS.length,
      });
    }
  }

  if (event.data.type === 'VERIFY_SHELL_ASSETS') {
    if (event.ports && event.ports[0]) {
      const replyPort = event.ports[0];
      caches
        .open(SHELL_CACHE)
        .then(async (cache) => {
          const missing = [];
          for (const asset of CORE_REQUIRED_ASSETS) {
            const match = await cache.match(asset);
            if (!match) missing.push(asset);
          }
          replyPort.postMessage({
            ok: missing.length === 0,
            missing,
            shellCache: SHELL_CACHE,
            version: BUILD_VERSION,
          });
        })
        .catch((err) => {
          replyPort.postMessage({
            ok: false,
            missing: ['__cache_open_error__'],
            error: err?.message || String(err),
            shellCache: SHELL_CACHE,
            version: BUILD_VERSION,
          });
        });
    }
  }
});
