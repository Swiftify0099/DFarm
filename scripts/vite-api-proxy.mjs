import dns from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'

const OFFLINE_DNS_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH'])

function parseHostname(proxyTarget) {
  try {
    return new URL(proxyTarget).hostname
  } catch {
    return ''
  }
}

function isRemoteHostname(hostname) {
  if (!hostname) return false
  const normalized = hostname.trim().toLowerCase()
  if (normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1') {
    return false
  }
  return net.isIP(hostname) === 0
}

/**
 * Builds a Vite ProxyOptions config for `/api` that:
 * 1. Pre-checks remote DNS resolution (with short 5s offline cooldown) inside `bypass` so offline/ENOTFOUND
 *    environments fail cleanly with JSON 503 instead of spamming Vite's `[vite] http proxy error` stack traces.
 * 2. Throttles duplicate console warnings (max once per 15s per error code).
 * 3. Attaches structured `upstreamCode` metadata so frontend clients fail fast on ENOTFOUND/ECONNREFUSED
 *    while still retrying genuine transient upstream resets.
 */
export function createResilientApiProxyConfig({
  proxyTarget,
  timeoutMs = 60000,
  enableLongTimeout = false,
  lookupHostname = (host) => dns.lookup(host),
  now = () => Date.now(),
  warn = (msg) => console.warn(msg),
}) {
  const targetHost = parseHostname(proxyTarget)
  const checkRemoteDns = isRemoteHostname(targetHost)
  const isHttps = /^https:\/\//i.test(proxyTarget)
  const isHttp = /^http:\/\//i.test(proxyTarget)
  // Node.js 19+ defaults globalAgent.keepAlive=true; remote edges (Render/Cloudflare) close idle TLS
  // sockets, causing `read ECONNRESET at TLSWrap.onStreamRead` when Vite reuses a stale pooled socket.
  const proxyAgent = isHttps
    ? new https.Agent({ keepAlive: false, maxSockets: 64 })
    : isHttp
    ? new http.Agent({ keepAlive: false, maxSockets: 64 })
    : undefined

  let lastDnsOkAtMs = 0
  let offlineUntilMs = 0
  let offlineCode = 'ENOTFOUND'
  let lastWarnAtMs = 0
  let lastWarnCode = ''
  let inFlightLookup = null

  const logProxyFailureThrottled = (req, code, extraNote) => {
    const t = now()
    if (code === lastWarnCode && t - lastWarnAtMs < 15000) {
      return
    }
    lastWarnAtMs = t
    lastWarnCode = code
    warn(
      `[vite-proxy] ${req?.method || 'REQ'} ${req?.url || ''} -> ${proxyTarget} failed (${code})${
        extraNote ? ` — ${extraNote}` : ''
      }`
    )
  }

  const sendProxyUnavailable = (req, res, code) => {
    const cleanCode = String(code || 'UPSTREAM_ERROR')
    const isDnsOffline = OFFLINE_DNS_CODES.has(cleanCode)
    const isConnRefused = cleanCode === 'ECONNREFUSED'
    const cooldownMs = isConnRefused ? 2000 : isDnsOffline ? 5000 : 0

    if (cooldownMs > 0) {
      offlineCode = cleanCode
      offlineUntilMs = now() + cooldownMs
      lastDnsOkAtMs = 0
    }

    const httpStatus = isDnsOffline || isConnRefused ? 503 : 502
    const note = isDnsOffline
      ? 'device offline or DNS unavailable; suppressing repeat proxy errors briefly'
      : isConnRefused
      ? 'backend port refused connection'
      : ''
    logProxyFailureThrottled(req, cleanCode, note)

    const message = isDnsOffline
      ? `Upstream API (${proxyTarget}) is unreachable (${cleanCode} — device offline or DNS unavailable). Operating in offline mode.`
      : isConnRefused
      ? `Upstream API (${proxyTarget}) refused connection (${cleanCode}). Ensure the backend server is running.`
      : `Upstream API (${proxyTarget}) closed or reset the connection (${cleanCode}). If using Render Free Tier, the backend may be waking up or restarting — please retry.`

    if (res && 'writeHead' in res && !res.headersSent && !res.writableEnded) {
      res.writeHead(httpStatus, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          success: false,
          error: {
            code: 'PROXY_UPSTREAM_UNAVAILABLE',
            upstreamCode: cleanCode,
            message,
          },
        })
      )
    }
  }

  const verifyUpstreamReachable = async () => {
    const t = now()
    if (t < offlineUntilMs) {
      return { ok: false, code: offlineCode }
    }
    if (!checkRemoteDns) {
      return { ok: true, code: null }
    }
    if (lastDnsOkAtMs > 0 && t - lastDnsOkAtMs < 5000) {
      return { ok: true, code: null }
    }
    if (inFlightLookup) {
      return inFlightLookup
    }
    inFlightLookup = Promise.resolve()
      .then(() => lookupHostname(targetHost))
      .then(() => {
        lastDnsOkAtMs = now()
        offlineUntilMs = 0
        return { ok: true, code: null }
      })
      .catch((err) => {
        const errCode = String(err?.code || 'ENOTFOUND')
        offlineCode = errCode
        offlineUntilMs = now() + 5000
        lastDnsOkAtMs = 0
        return { ok: false, code: errCode }
      })
      .finally(() => {
        inFlightLookup = null
      })
    return inFlightLookup
  }

  return {
    target: proxyTarget,
    changeOrigin: true,
    secure: isHttps,
    ...(proxyAgent ? { agent: proxyAgent } : {}),
    timeout: timeoutMs,
    proxyTimeout: timeoutMs,
    async bypass(req, res) {
      const check = await verifyUpstreamReachable()
      if (!check.ok) {
        sendProxyUnavailable(req, res, check.code)
        // Return a string URL after ending `res` so Vite exits proxyMiddleware cleanly without spawning proxy.web()
        return req.url || '/api'
      }
      return undefined
    },
    configure(proxy) {
      if (enableLongTimeout) {
        proxy.on('proxyReq', (proxyReq, req) => {
          if (typeof req.setTimeout === 'function') req.setTimeout(timeoutMs)
          if (typeof proxyReq.setTimeout === 'function') proxyReq.setTimeout(timeoutMs)
        })
      }
      proxy.on('error', (err, req, res) => {
        const code = err?.code || err?.message || 'UPSTREAM_ERROR'
        sendProxyUnavailable(req, res, code)
      })
      proxy.on('econnreset', (err, req, res) => {
        const code = err?.code || err?.message || 'ECONNRESET'
        sendProxyUnavailable(req, res, code)
      })
    },
  }
}
