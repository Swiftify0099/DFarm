import { defineConfig, loadEnv, type Plugin, type ProxyOptions } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import fs from 'node:fs'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const MAX_INLINED_CSS_BYTES = 100 * 1024

/**
 * Inlines the compiled stylesheet directly into dist/index.html when compact
 * so initial login render is never blocked by an external CSS network round-trip.
 * Compliant with strict CSP (`style-src 'self' 'unsafe-inline'`, `script-src 'self'`).
 */
function inlineCriticalCssPlugin(): Plugin {
  return {
    name: 'dfarm-inline-critical-css',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const htmlAsset = bundle['index.html']
      if (!htmlAsset || htmlAsset.type !== 'asset') return

      let html =
        typeof htmlAsset.source === 'string'
          ? htmlAsset.source
          : Buffer.from(htmlAsset.source).toString('utf-8')

      const cssLinkRegex = /<link\s+rel="stylesheet"[^>]*href="([^"]+\.css)"[^>]*>\s*/gi
      const inlinedStyles: string[] = []
      const removedCssKeys: string[] = []

      html = html.replace(cssLinkRegex, (fullTag, href: string) => {
        const assetKey = href.replace(/^\/+/, '')
        const cssAsset = bundle[assetKey]
        if (!cssAsset || cssAsset.type !== 'asset') return fullTag

        const cssText =
          typeof cssAsset.source === 'string'
            ? cssAsset.source
            : Buffer.from(cssAsset.source).toString('utf-8')

        if (Buffer.byteLength(cssText, 'utf-8') > MAX_INLINED_CSS_BYTES) {
          return fullTag
        }

        const safeCss = cssText.replace(/<\/style/gi, '<\\/style')
        inlinedStyles.push(`<style data-inlined-critical-css>${safeCss}</style>`)
        removedCssKeys.push(assetKey)
        return ''
      })

      if (inlinedStyles.length > 0) {
        html = html.replace(/<style\s+data-critical-shell>[\s\S]*?<\/style>\s*/i, '')
        html = html.replace('</head>', `    ${inlinedStyles.join('\n    ')}\n  </head>`)
        htmlAsset.source = html
        for (const key of removedCssKeys) {
          delete bundle[key]
        }
      }
    },
  }
}

function cloudflareSpaFallbackPlugin(): Plugin {
  return {
    name: 'cloudflare-spa-fallback',
    closeBundle() {
      const distIndex = path.resolve(__dirname, './dist/index.html')
      const dist200 = path.resolve(__dirname, './dist/200.html')
      if (fs.existsSync(distIndex)) {
        fs.copyFileSync(distIndex, dist200)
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

  const sendProxyUnavailable = (req: any, res: any, code: string) => {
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
  }

  const apiProxyConfig: ProxyOptions = {
    target: proxyTarget,
    changeOrigin: true,
    secure: proxyTarget.startsWith('https://'),
    timeout: 240000,
    proxyTimeout: 240000,
    configure: (proxy) => {
      proxy.on('proxyReq', (proxyReq, req) => {
        req.setTimeout(240000)
        proxyReq.setTimeout(240000)
      })
      proxy.on('error', (err, req, res) => {
        const code = (err as NodeJS.ErrnoException)?.code || err.message
        sendProxyUnavailable(req, res, code)
      })
      proxy.on('econnreset', (err, req, res) => {
        const code = (err as NodeJS.ErrnoException)?.code || err?.message || 'ECONNRESET'
        sendProxyUnavailable(req, res, code)
      })
    },
  }

  const longRequestTimeoutPlugin: Plugin = {
    name: 'dfarm-long-request-timeout',
    configureServer(server) {
      const httpSrv = server.httpServer as { setTimeout?: (ms: number) => void; requestTimeout?: number } | null
      if (httpSrv) {
        if (typeof httpSrv.setTimeout === 'function') httpSrv.setTimeout(240000)
        if ('requestTimeout' in httpSrv) httpSrv.requestTimeout = 240000
      }
    },
  }

  return {
    plugins: [react(), tailwindcss(), inlineCriticalCssPlugin(), cloudflareSpaFallbackPlugin(), longRequestTimeoutPlugin],
    server: {
      port: 5174,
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
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: (id: string) => {
            if (id.includes('node_modules')) {
              if (
                /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/.test(
                  id
                )
              ) {
                return 'vendor-react'
              }
              if (id.includes('@tanstack')) {
                return 'vendor-query'
              }
            }
          },
        },
      },
    },
  }
})
