import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import fs from 'node:fs'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'url'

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

function resolveBuildMetadata() {
  const pkgPath = path.resolve(__dirname, './package.json')
  let appVersion = '1.0.0'
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
    if (pkg?.version && pkg.version !== '0.0.0') {
      appVersion = String(pkg.version)
    }
  } catch {
    // Keep default 1.0.0
  }

  let gitSha = process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA || 'local'
  if (gitSha === 'local') {
    try {
      gitSha = execSync('git rev-parse --short HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim()
    } catch {
      gitSha = 'unknown'
    }
  } else {
    gitSha = String(gitSha).slice(0, 8)
  }

  const buildTimestamp = new Date().toISOString()
  const buildVersion = `v${appVersion}.${Date.now().toString(36)}`
  return { appVersion, buildVersion, buildTimestamp, gitSha }
}

const DFARM_BUILD_META = resolveBuildMetadata()

function dfarmPwaPlugin(): Plugin {
  return {
    name: 'dfarm-pwa-builder',
    closeBundle() {
      const distDir = path.resolve(__dirname, './dist')
      const distIndex = path.resolve(distDir, 'index.html')
      const dist200 = path.resolve(distDir, '200.html')
      const distSw = path.resolve(distDir, 'sw.js')
      const distVersionJson = path.resolve(distDir, 'version.json')
      const assetsDir = path.resolve(distDir, 'assets')

      const meta = DFARM_BUILD_META

      // 1. Inject non-secret build/version metadata <meta> tags into index.html BEFORE copying 200.html
      if (fs.existsSync(distIndex)) {
        let html = fs.readFileSync(distIndex, 'utf-8')
        const metaTags = [
          `<meta name="dfarm-app-version" content="${meta.appVersion}" />`,
          `<meta name="dfarm-build-version" content="${meta.buildVersion}" />`,
          `<meta name="dfarm-build-timestamp" content="${meta.buildTimestamp}" />`,
          `<meta name="dfarm-git-sha" content="${meta.gitSha}" />`,
        ].join('\n    ')
        if (!html.includes('name="dfarm-build-version"')) {
          html = html.replace('</head>', `    ${metaTags}\n  </head>`)
          fs.writeFileSync(distIndex, html, 'utf-8')
        }
        fs.copyFileSync(distIndex, dist200)
      }

      // 2. Write static /version.json for diagnostic inspection (no secrets/user data)
      fs.writeFileSync(
        distVersionJson,
        JSON.stringify(
          {
            appVersion: meta.appVersion,
            buildVersion: meta.buildVersion,
            buildTimestamp: meta.buildTimestamp,
            gitSha: meta.gitSha,
          },
          null,
          2
        ),
        'utf-8'
      )

      // 3. Precache Asset Discovery & Service Worker Injection
      if (fs.existsSync(distSw) && fs.existsSync(assetsDir)) {
        const files = fs.readdirSync(assetsDir)
        // Only precache core JS and CSS chunks (EXCLUDE large wasm, onnx, map)
        const precacheAssets = files
          .filter((f) => (f.endsWith('.js') || f.endsWith('.css')) && !f.endsWith('.map'))
          .map((f) => `/assets/${f}`)

        let swContent = fs.readFileSync(distSw, 'utf-8')
        swContent = swContent.replace(
          "const BUILD_VERSION = '__DFARM_BUILD_VERSION__';",
          `const BUILD_VERSION = '${meta.buildVersion}';`
        )
        swContent = swContent.replace(
          "const APP_VERSION = '__DFARM_APP_VERSION__';",
          `const APP_VERSION = '${meta.appVersion}';`
        )
        swContent = swContent.replace(
          "const BUILD_TIMESTAMP = '__DFARM_BUILD_TIMESTAMP__';",
          `const BUILD_TIMESTAMP = '${meta.buildTimestamp}';`
        )
        swContent = swContent.replace(
          "const BUILD_GIT_SHA = '__DFARM_GIT_SHA__';",
          `const BUILD_GIT_SHA = '${meta.gitSha}';`
        )
        swContent = swContent.replace(
          'const INJECTED_ASSETS = __DFARM_PRECACHE_ASSETS__;',
          `const INJECTED_ASSETS = ${JSON.stringify(precacheAssets)};`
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
export default defineConfig({
  plugins: [onnxWasmMiddlewarePlugin(), dfarmPwaPlugin(), react(), tailwindcss()],
  define: {
    __DFARM_APP_VERSION__: JSON.stringify(DFARM_BUILD_META.appVersion),
    __DFARM_BUILD_VERSION__: JSON.stringify(DFARM_BUILD_META.buildVersion),
    __DFARM_BUILD_TIMESTAMP__: JSON.stringify(DFARM_BUILD_META.buildTimestamp),
    __DFARM_GIT_SHA__: JSON.stringify(DFARM_BUILD_META.gitSha),
  },
  assetsInclude: ['**/*.onnx'],
  server: {
    port: 5175,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
    proxy: {
      '/api': {
        target: 'https://dfarm-backend.onrender.com',
        changeOrigin: true,
        secure: true,
      },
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
    // Without this, Vite pre-bundles @tanstack/react-query against the root
    // node_modules/react while the app bundle uses the local react copy,
    // producing two React instances → "Invalid hook call" / useEffect null crash.
    dedupe: ['react', 'react-dom', 'react-dom/client'],
  },
  // Explicitly include deps that need to be pre-bundled together with the
  // deduplicated React so esbuild uses one consistent react reference.
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      '@tanstack/react-query',
      'react-router-dom',
    ],
    force: false, // set to true temporarily if the error ever reappears after a cold start
  },
})
