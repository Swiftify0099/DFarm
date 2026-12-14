import { defineConfig, loadEnv, type Plugin, type ResolvedConfig, type ProxyOptions } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'url'
import {
  DFARM_APP_DEFAULT_VERSION,
  DFARM_INDEXEDDB_SCHEMA_VERSION,
  DFARM_KEYSTORE_SCHEMA_VERSION,
} from './src/config/pwa-constants.ts'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

/**
 * Custom middleware to serve ONNX WebAssembly (.wasm) and ESM loader (.mjs) files
 * directly before Vite's transform middleware intercepts dynamic import() queries (?import).
 * This prevents Vite from throwing:
 * "Failed to load url ... This file is in /public and will be copied as-is during build without going through plugin transforms"
 */
function onnxWasmMiddlewarePlugin(): Plugin {
  return {
    name: 'onnx-wasm-middleware',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url || ''
        const cleanPath = rawUrl.split('?')[0]
        if (cleanPath.startsWith('/ort-wasm') || cleanPath.startsWith('/ort.')) {
          const filePath = path.resolve(__dirname, './public', '.' + cleanPath)
          if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
            const ext = path.extname(filePath)
            if (ext === '.mjs' || ext === '.js') {
              res.setHeader('Content-Type', 'application/javascript; charset=utf-8')
            } else if (ext === '.wasm') {
              res.setHeader('Content-Type', 'application/wasm')
            }
            res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
            res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
            res.setHeader('Access-Control-Allow-Origin', '*')
            const content = fs.readFileSync(filePath)
            res.end(content)
            return
          }
        }
        next()
      })
    },
  }
}

interface DfarmBuildMetadata {
  appVersion: string
  buildVersion: string
  buildTimestamp: string
  gitSha: string
  indexedDbSchemaVersion: number
  keystoreSchemaVersion: number
}

function resolveBuildMetadata(): DfarmBuildMetadata {
  const pkgPath = path.resolve(__dirname, './package.json')
  let appVersion = process.env.DFARM_APP_VERSION?.trim() || DFARM_APP_DEFAULT_VERSION
  if (!process.env.DFARM_APP_VERSION) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
      if (pkg?.version && pkg.version !== '0.0.0') {
        appVersion = String(pkg.version)
      }
    } catch {
      // Keep default app version
    }
  }

  let gitSha =
    process.env.CF_PAGES_COMMIT_SHA ||
    process.env.WORKERS_CI_COMMIT_SHA ||
    process.env.GITHUB_SHA ||
    'local'
  if (gitSha === 'local') {
    try {
      gitSha = execSync('git rev-parse --short=8 HEAD', {
        cwd: __dirname,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .toString()
        .trim()
    } catch {
      gitSha = 'unknown'
    }
  } else {
    gitSha = String(gitSha).slice(0, 8)
  }

  const buildTimestamp =
    process.env.DFARM_BUILD_TIMESTAMP_OVERRIDE?.trim() || new Date().toISOString()
  const timestampEpoch36 = Date.parse(buildTimestamp).toString(36)
  const buildVersion =
    process.env.DFARM_BUILD_VERSION_OVERRIDE?.trim() ||
    `v${appVersion}-${gitSha}-${timestampEpoch36}`

  return {
    appVersion,
    buildVersion,
    buildTimestamp,
    gitSha,
    indexedDbSchemaVersion: DFARM_INDEXEDDB_SCHEMA_VERSION,
    keystoreSchemaVersion: DFARM_KEYSTORE_SCHEMA_VERSION,
  }
}

const DFARM_BUILD_META = resolveBuildMetadata()

function stripExistingDfarmMetaTags(html: string): string {
  return html.replace(/^[ \t]*<meta\s+name="dfarm-[^"]+"\s+content="[^"]*"\s*\/?>\r?\n?/gm, '')
}

function computePrecacheAssetHash(distDir: string, precacheAssets: string[]): string {
  const hash = crypto.createHash('sha256')
  const sorted = [...precacheAssets].sort()
  for (const rel of sorted) {
    hash.update(rel)
    const full = path.resolve(distDir, '.' + rel)
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      hash.update(fs.readFileSync(full))
    }
  }
  return hash.digest('hex').slice(0, 12)
}

function renderSwScript(
  template: string,
  meta: DfarmBuildMetadata,
  precacheAssets: string[],
  assetHash: string,
  isDevServer: boolean
): string {
  const serializedAssets = JSON.stringify(precacheAssets)
  let swContent = template
    .replace('const DEV_SERVER_RUNTIME = false;', `const DEV_SERVER_RUNTIME = ${isDevServer ? 'true' : 'false'};`)
    .replace("const BUILD_VERSION = '__DFARM_BUILD_VERSION__';", `const BUILD_VERSION = '${meta.buildVersion}';`)
    .replace("const APP_VERSION = '__DFARM_APP_VERSION__';", `const APP_VERSION = '${meta.appVersion}';`)
    .replace(
      "const BUILD_TIMESTAMP = '__DFARM_BUILD_TIMESTAMP__';",
      `const BUILD_TIMESTAMP = '${meta.buildTimestamp}';`
    )
    .replace("const BUILD_GIT_SHA = '__DFARM_GIT_SHA__';", `const BUILD_GIT_SHA = '${meta.gitSha}';`)
    .replace("const ASSET_HASH = '__DFARM_ASSET_HASH__';", `const ASSET_HASH = '${assetHash}';`)
    .replace(
      "const SCHEMA_VERSION = Number('__DFARM_SCHEMA_VERSION__') || 0;",
      `const SCHEMA_VERSION = ${meta.indexedDbSchemaVersion};`
    )
    .replace("const INJECTED_ASSETS_RAW = '__DFARM_PRECACHE_ASSETS__';", `const INJECTED_ASSETS_RAW = ${serializedAssets};`)
    .replace('const INJECTED_ASSETS = __DFARM_PRECACHE_ASSETS__;', `const INJECTED_ASSETS = ${serializedAssets};`)

  const leftover = swContent.match(/__DFARM_[A-Z_]+__/g)
  if (leftover && leftover.length > 0) {
    throw new Error(`[dfarm-pwa-builder] Unreplaced SW template placeholders: ${leftover.join(', ')}`)
  }
  return swContent
}

function buildVersionManifestPayload(
  meta: DfarmBuildMetadata,
  precacheAssets: string[],
  assetHash: string
) {
  return {
    appVersion: meta.appVersion,
    buildVersion: meta.buildVersion,
    buildId: meta.buildVersion,
    buildTimestamp: meta.buildTimestamp,
    gitSha: meta.gitSha,
    assetHash,
    indexedDbSchemaVersion: meta.indexedDbSchemaVersion,
    keystoreSchemaVersion: meta.keystoreSchemaVersion,
    assets: precacheAssets,
  }
}

function dfarmPwaPlugin(): Plugin {
  let isProductionBuild = false

  return {
    name: 'dfarm-pwa-builder',
    configResolved(config: ResolvedConfig) {
      isProductionBuild = config.command === 'build' && !process.env.VITEST
    },
    configureServer(server) {
      const publicSw = path.resolve(__dirname, './public/sw.js')
      server.middlewares.use((req, res, next) => {
        const cleanPath = (req.url || '').split('?')[0]
        if (cleanPath === '/sw.js' && fs.existsSync(publicSw)) {
          const swTemplate = fs.readFileSync(publicSw, 'utf-8')
          const rendered = renderSwScript(swTemplate, DFARM_BUILD_META, [], 'dev-local', true)
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8')
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
          res.setHeader('Service-Worker-Allowed', '/')
          res.end(rendered)
          return
        }
        if (cleanPath === '/version.json') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
          res.end(JSON.stringify(buildVersionManifestPayload(DFARM_BUILD_META, [], 'dev-local'), null, 2))
          return
        }
        next()
      })
    },
    closeBundle() {
      // Never mutate dist/ during vitest or dev server runs
      if (!isProductionBuild) return

      const distDir = path.resolve(__dirname, './dist')
      const distIndex = path.resolve(distDir, 'index.html')
      const dist200 = path.resolve(distDir, '200.html')
      const distSw = path.resolve(distDir, 'sw.js')
      const publicSw = path.resolve(__dirname, './public/sw.js')
      const distVersionJson = path.resolve(distDir, 'version.json')
      const assetsDir = path.resolve(distDir, 'assets')

      const meta = DFARM_BUILD_META

      const precacheAssets = fs.existsSync(assetsDir)
        ? fs
            .readdirSync(assetsDir)
            .filter((f) => (f.endsWith('.js') || f.endsWith('.css')) && !f.endsWith('.map'))
            .sort()
            .map((f) => `/assets/${f}`)
        : []

      const assetHash = computePrecacheAssetHash(distDir, precacheAssets)

      // 1. Inject non-secret build/version metadata <meta> tags into index.html BEFORE copying 200.html
      if (fs.existsSync(distIndex)) {
        let html = stripExistingDfarmMetaTags(fs.readFileSync(distIndex, 'utf-8'))
        const metaTags = [
          `<meta name="dfarm-app-version" content="${meta.appVersion}" />`,
          `<meta name="dfarm-build-version" content="${meta.buildVersion}" />`,
          `<meta name="dfarm-build-timestamp" content="${meta.buildTimestamp}" />`,
          `<meta name="dfarm-git-sha" content="${meta.gitSha}" />`,
          `<meta name="dfarm-asset-hash" content="${assetHash}" />`,
          `<meta name="dfarm-schema-version" content="${meta.indexedDbSchemaVersion}" />`,
        ].join('\n    ')
        html = html.replace('</head>', `    ${metaTags}\n  </head>`)
        fs.writeFileSync(distIndex, html, 'utf-8')
        fs.copyFileSync(distIndex, dist200)
      }

      // 2. Write static /version.json for no-store runtime version drift detection
      fs.writeFileSync(
        distVersionJson,
        JSON.stringify(buildVersionManifestPayload(meta, precacheAssets, assetHash), null, 2),
        'utf-8'
      )

      // 3. Always build dist/sw.js from clean public/sw.js template
      const swTemplatePath = fs.existsSync(publicSw) ? publicSw : distSw
      if (fs.existsSync(swTemplatePath)) {
        const swContent = renderSwScript(
          fs.readFileSync(swTemplatePath, 'utf-8'),
          meta,
          precacheAssets,
          assetHash,
          false
        )
        fs.writeFileSync(distSw, swContent, 'utf-8')
      }
    },
  }
}

const rootReactDir = path.resolve(__dirname, '../../node_modules/react')
const localReactDir = path.resolve(__dirname, './node_modules/react')
const resolvedReactDir = fs.existsSync(rootReactDir) ? rootReactDir : localReactDir

const rootReactDomDir = path.resolve(__dirname, '../../node_modules/react-dom')
const localReactDomDir = path.resolve(__dirname, './node_modules/react-dom')
const resolvedReactDomDir = fs.existsSync(rootReactDomDir) ? rootReactDomDir : localReactDomDir

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const rootEnv = loadEnv(mode, path.resolve(__dirname, '../../'), '')
  const localEnv = loadEnv(mode, __dirname, '')
  const proxyTarget = (
    localEnv.VITE_API_PROXY_TARGET ||
    rootEnv.VITE_API_PROXY_TARGET ||
    'https://dfarm-backend.onrender.com'
  )
    .trim()
    .replace(/\/+$/, '')

  const apiProxyConfig: ProxyOptions = {
    target: proxyTarget,
    changeOrigin: true,
    secure: proxyTarget.startsWith('https://'),
    timeout: 60000,
    proxyTimeout: 60000,
    configure: (proxy) => {
      proxy.on('error', (err, req, res) => {
        const code = (err as NodeJS.ErrnoException)?.code || err.message
        console.warn(`[vite-proxy] ${req?.method || 'REQ'} ${req?.url || ''} -> ${proxyTarget} failed (${code})`)
        if (res && 'writeHead' in res && !res.headersSent && !res.writableEnded) {
          res.writeHead(502, { 'Content-Type': 'application/json' })
          res.end(
            JSON.stringify({
              success: false,
              error: {
                code: 'PROXY_UPSTREAM_UNAVAILABLE',
                message: `Upstream API (${proxyTarget}) closed or reset the connection (${code}). If using Render Free Tier, the backend may be waking up or restarting — please retry.`,
              },
            })
          )
        }
      })
    },
  }

  return {
    plugins: [onnxWasmMiddlewarePlugin(), dfarmPwaPlugin(), react(), tailwindcss()],
    define: {
      __DFARM_APP_VERSION__: JSON.stringify(DFARM_BUILD_META.appVersion),
      __DFARM_BUILD_VERSION__: JSON.stringify(DFARM_BUILD_META.buildVersion),
      __DFARM_BUILD_TIMESTAMP__: JSON.stringify(DFARM_BUILD_META.buildTimestamp),
      __DFARM_GIT_SHA__: JSON.stringify(DFARM_BUILD_META.gitSha),
      __DFARM_SCHEMA_VERSION__: JSON.stringify(DFARM_BUILD_META.indexedDbSchemaVersion),
      __DFARM_KEYSTORE_SCHEMA_VERSION__: JSON.stringify(DFARM_BUILD_META.keystoreSchemaVersion),
    },
    assetsInclude: ['**/*.onnx'],
    server: {
      port: 5175,
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      },
      proxy: {
        '/api': apiProxyConfig,
      },
    },
    resolve: {
      alias: [
        { find: '@', replacement: path.resolve(__dirname, './src') },
        { find: /^react$/, replacement: resolvedReactDir },
        { find: /^react\/(.*)$/, replacement: path.join(resolvedReactDir, '$1') },
        { find: /^react-dom$/, replacement: resolvedReactDomDir },
        { find: /^react-dom\/(.*)$/, replacement: path.join(resolvedReactDomDir, '$1') },
      ],
      // Force a single React instance across the monorepo.
      dedupe: ['react', 'react-dom', 'react-dom/client'],
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        '@tanstack/react-query',
        'react-router-dom',
      ],
      force: false,
    },
  }
})
