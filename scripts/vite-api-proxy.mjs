import dnsCb from 'node:dns'
import dns from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'

const OFFLINE_DNS_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH'])
const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const RETRYABLE_SOCKET_CODES = new Set([
  'ECONNRESET',
  'EPIPE',
  'ECONNABORTED',
  'ERR_TLS_HANDSHAKE_TIMEOUT',
])
const RETRYABLE_SOCKET_MESSAGE_RE =
  /socket hang up|client network socket disconnected before secure tls connection was established|econnreset|socket disconnected/i
const NON_RETRYABLE_CODES = new Set([
  ...OFFLINE_DNS_CODES,
  'ECONNREFUSED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'CERT_HAS_EXPIRED',
])

/**
 * DNS lookup helper that orders IPv4 ahead of IPv6 while retaining IPv6 fallback.
 * Prevents broken DNS64/NAT64 IPv6 prefixes (e.g. `64:ff9b::`) from stalling TLS
 * handshakes or triggering premature ECONNRESET/ENETUNREACH failures on Windows.
 */
export function createIpv4FirstLookup(lookupFn = dnsCb.lookup) {
  return function ipv4FirstLookup(hostname, options, callback) {
    let opts = options
    let cb = callback
    if (typeof opts === 'function') {
      cb = opts
      opts = {}
    }
    const baseOpts = opts && typeof opts === 'object' ? { ...opts, all: true } : { all: true }
    lookupFn(hostname, baseOpts, (err, addresses) => {
      if (err) {
        cb(err)
        return
      }
      const list = Array.isArray(addresses) ? addresses : []
      if (list.length === 0) {
        cb(Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), { code: 'ENOTFOUND' }))
        return
      }
      const sorted = [...list].sort(
        (a, b) => (a?.family === 4 ? 0 : 1) - (b?.family === 4 ? 0 : 1)
      )
      if (opts && opts.all) {
        cb(null, sorted)
        return
      }
      cb(null, sorted[0].address, sorted[0].family)
    })
  }
}

function parseTargetUrl(proxyTarget) {
  try {
    return new URL(proxyTarget)
  } catch {
    return null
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

function isRetryableSocketError(err, elapsedMs, timeoutMs) {
  if (!err) return false
  const code = String(err.code || '').toUpperCase()
  const message = String(err.message || '')
  if (NON_RETRYABLE_CODES.has(code)) return false
  if (code === 'ETIMEDOUT') {
    // Only retry fast connect/handshake timeouts, never full request timeouts.
    return elapsedMs < Math.min(10000, Math.max(1000, timeoutMs / 2))
  }
  if (RETRYABLE_SOCKET_CODES.has(code)) return true
  if (code.startsWith('ERR_SSL_') || code.startsWith('ERR_TLS_')) return true
  return RETRYABLE_SOCKET_MESSAGE_RE.test(message)
}

function requestHasBody(req) {
  const contentLength = req?.headers?.['content-length']
  if (contentLength !== undefined && Number(contentLength) > 0) return true
  if (req?.headers?.['transfer-encoding']) return true
  return false
}

function buildUpstreamPath(targetUrl, reqUrl) {
  const basePath =
    !targetUrl.pathname || targetUrl.pathname === '/'
      ? ''
      : targetUrl.pathname.replace(/\/+$/, '')
  const raw = reqUrl || '/'
  return `${basePath}${raw.startsWith('/') ? raw : `/${raw}`}`
}

function buildOutgoingHeaders(req, targetUrl, disableKeepAlive) {
  const out = {}
  const src = req?.headers || {}
  for (const [rawKey, value] of Object.entries(src)) {
    if (value === undefined) continue
    const key = rawKey.toLowerCase()
    if (key.startsWith(':')) continue
    if (
      key === 'host' ||
      key === 'connection' ||
      key === 'keep-alive' ||
      key === 'proxy-connection'
    ) {
      continue
    }
    out[key] = value
  }
  out.host = targetUrl.host
  if (disableKeepAlive) {
    out.connection = 'close'
  }
  const method = String(req?.method || 'GET').toUpperCase()
  if (
    (method === 'DELETE' || method === 'OPTIONS') &&
    !out['content-length'] &&
    !out['transfer-encoding']
  ) {
    out['content-length'] = '0'
  }
  return out
}

function buildResponseHeaders(req, proxyRes) {
  const out = {}
  const isHttp2 = Number(req?.httpVersionMajor || 1) > 1
  for (const [rawKey, value] of Object.entries(proxyRes?.headers || {})) {
    if (value === undefined) continue
    const key = rawKey.toLowerCase()
    // Strip hop-by-hop framing/connection headers so upstream `Connection: close`
    // does not tear down the local browser <-> Vite connection.
    if (key === 'transfer-encoding' || key === 'connection' || key === 'keep-alive') continue
    if (isHttp2 && key === 'proxy-connection') continue
    out[key] = value
  }
  return out
}

/**
 * Builds a Vite ProxyOptions config for `/api` that:
 * 1. Pre-checks remote DNS resolution (with short 5s offline cooldown) inside `bypass` so offline/ENOTFOUND
 *    environments fail cleanly with JSON 503 instead of spamming Vite's `[vite] http proxy error` stack traces.
 * 2. Uses IPv4-first DNS ordering with IPv6 fallback (`autoSelectFamily`) and disables stale keep-alive
 *    socket reuse + sets `Connection: close` BEFORE headers are sent (avoiding the dead `proxyReq`
 *    `headersSent` path in `http-proxy-3`).
 * 3. Forwards HTTP `/api` requests inside `bypass` with automatic bounded retries on transient TLS/socket
 *    disconnects (`socket hang up`, `onConnectEnd`, `ECONNRESET`, `EPIPE`) for idempotent bodyless requests
 *    (`GET`, `HEAD`, `OPTIONS`), preventing Vite's unconditional `[vite] http proxy error` listener from
 *    dumping stack traces for recovered retries or aborted requests.
 * 4. Cleans up upstream requests and retry timers on client abort and strips `req.destroyed` false positives.
 * 5. Throttles duplicate console warnings per error code (max once per 15s) and attaches structured
 *    `upstreamCode` metadata so frontend clients fail fast on ENOTFOUND/ECONNREFUSED.
 */
export function createResilientApiProxyConfig({
  proxyTarget,
  timeoutMs = 60000,
  enableLongTimeout = false,
  maxRetries = 2,
  retryDelayMs = 150,
  lookupHostname = (host) => dns.lookup(host),
  lookupFn = dnsCb.lookup,
  now = () => Date.now(),
  warn = (msg) => console.warn(msg),
}) {
  const targetUrl = parseTargetUrl(proxyTarget)
  const targetHost = targetUrl?.hostname || ''
  const checkRemoteDns = isRemoteHostname(targetHost)
  const isHttps = /^https:\/\//i.test(proxyTarget)
  const isHttp = /^http:\/\//i.test(proxyTarget)
  const ipv4FirstLookup = createIpv4FirstLookup(lookupFn)
  // Node.js 19+ defaults globalAgent.keepAlive=true; remote edges (Render/Cloudflare) close idle TLS
  // sockets, causing `read ECONNRESET at TLSWrap.onStreamRead` when Vite reuses a stale pooled socket.
  const proxyAgent = isHttps
    ? new https.Agent({
        keepAlive: false,
        maxSockets: 64,
        autoSelectFamily: true,
        autoSelectFamilyAttemptTimeout: 500,
        lookup: ipv4FirstLookup,
      })
    : isHttp
    ? new http.Agent({
        keepAlive: false,
        maxSockets: 64,
        autoSelectFamily: true,
        autoSelectFamilyAttemptTimeout: 500,
        lookup: ipv4FirstLookup,
      })
    : undefined

  let lastDnsOkAtMs = 0
  let offlineUntilMs = 0
  let offlineCode = 'ENOTFOUND'
  const lastWarnAtByCode = new Map()
  let inFlightLookup = null

  // Do not check `req.destroyed`: in Node.js 22 IncomingMessage sets `destroyed = true` after normal EOF
  // even while the client is still waiting for the response.
  const isClientClosed = (req, res) =>
    Boolean(req?.aborted || res?.destroyed || req?.socket?.destroyed || res?.socket?.destroyed)

  const logProxyFailureThrottled = (req, code, extraNote) => {
    const t = now()
    const prev = lastWarnAtByCode.get(code) ?? 0
    if (t - prev < 15000) {
      return
    }
    lastWarnAtByCode.set(code, t)
    warn(
      `[vite-proxy] ${req?.method || 'REQ'} ${req?.url || ''} -> ${proxyTarget} failed (${code})${
        extraNote ? ` — ${extraNote}` : ''
      }`
    )
  }

  const sendProxyUnavailable = (req, res, code) => {
    if (isClientClosed(req, res)) {
      return
    }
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

  const forwardWithRetry = (req, res) =>
    new Promise((resolve) => {
      const method = String(req?.method || 'GET').toUpperCase()
      const canRetry = IDEMPOTENT_METHODS.has(method) && !requestHasBody(req)
      const maxAttempts = canRetry ? 1 + Math.max(0, maxRetries) : 1
      const disableKeepAlive = Boolean(proxyAgent && !proxyAgent.keepAlive)
      const outgoingHeaders = buildOutgoingHeaders(req, targetUrl, disableKeepAlive)
      const upstreamPath = buildUpstreamPath(targetUrl, req?.url)
      const requestHostname = targetUrl.hostname.replace(/^\[|\]$/g, '')
      const requestPort = targetUrl.port ? Number(targetUrl.port) : isHttps ? 443 : 80
      const requestModule = isHttps ? https : http

      let finished = false
      let clientAborted = false
      let activeProxyReq = null
      let activeProxyRes = null
      let retryTimer = null

      const finish = () => {
        if (finished) return
        finished = true
        if (retryTimer) {
          clearTimeout(retryTimer)
          retryTimer = null
        }
        if (typeof res?.off === 'function') {
          res.off('close', onClientClose)
          res.off('error', onResError)
        }
        if (typeof req?.off === 'function') {
          req.off('error', onReqError)
        }
        if (clientAborted && res && !res.writableEnded && typeof res.end === 'function') {
          try {
            res.end()
          } catch {
            // Ignore write errors on already-closed client sockets.
          }
        }
        resolve()
      }

      const abortUpstream = () => {
        clientAborted = true
        if (retryTimer) {
          clearTimeout(retryTimer)
          retryTimer = null
        }
        if (activeProxyReq && !activeProxyReq.destroyed) {
          activeProxyReq.destroy()
        }
        if (activeProxyRes && !activeProxyRes.destroyed) {
          activeProxyRes.destroy()
        }
        finish()
      }

      const onClientClose = () => {
        if (res.writableEnded || res.writableFinished) return
        abortUpstream()
      }

      const onResError = () => {
        if (res.writableEnded || res.writableFinished) return
        abortUpstream()
      }

      const onReqError = () => {
        if (res.writableEnded || res.writableFinished) return
        abortUpstream()
      }

      if (enableLongTimeout && typeof req?.setTimeout === 'function') {
        req.setTimeout(timeoutMs)
      }
      if (typeof res?.on === 'function') {
        res.on('close', onClientClose)
        res.on('error', onResError)
      }
      if (typeof req?.on === 'function') {
        req.on('error', onReqError)
      }

      const attemptRequest = (attempt) => {
        if (finished || clientAborted || isClientClosed(req, res)) {
          clientAborted = true
          finish()
          return
        }

        const attemptStartedAt = now()
        let attemptSettled = false
        let responseStarted = false

        const proxyReq = requestModule.request({
          protocol: targetUrl.protocol,
          hostname: requestHostname,
          port: requestPort,
          path: upstreamPath,
          method,
          headers: outgoingHeaders,
          agent: proxyAgent,
          ...(isHttps
            ? {
                rejectUnauthorized: true,
                ...(net.isIP(requestHostname) === 0 ? { servername: requestHostname } : {}),
              }
            : {}),
        })
        activeProxyReq = proxyReq

        if (timeoutMs > 0 && typeof proxyReq.setTimeout === 'function') {
          proxyReq.setTimeout(timeoutMs, () => {
            proxyReq.destroy(
              Object.assign(new Error(`Upstream timeout after ${timeoutMs}ms`), {
                code: 'ETIMEDOUT',
              })
            )
          })
        }

        proxyReq.on('response', (proxyRes) => {
          if (attemptSettled || finished || clientAborted || isClientClosed(req, res)) {
            proxyRes.resume()
            if (!finished) {
              clientAborted = true
              finish()
            }
            return
          }
          attemptSettled = true
          responseStarted = true
          activeProxyRes = proxyRes
          lastDnsOkAtMs = now()
          offlineUntilMs = 0

          const respHeaders = buildResponseHeaders(req, proxyRes)
          const statusCode = proxyRes.statusCode || 502
          if (!res.headersSent && !res.writableEnded) {
            res.writeHead(statusCode, respHeaders)
            const contentType = String(respHeaders['content-type'] || '')
            if (
              contentType.includes('text/event-stream') &&
              typeof res.flushHeaders === 'function'
            ) {
              res.flushHeaders()
            }
          }

          proxyRes.on('error', (err) => {
            if (clientAborted || isClientClosed(req, res)) {
              finish()
              return
            }
            const code = err?.code || err?.message || 'UPSTREAM_ERROR'
            logProxyFailureThrottled(req, String(code), 'upstream stream interrupted')
            if (!res.writableEnded && typeof res.destroy === 'function') {
              res.destroy()
            }
            finish()
          })

          if (method === 'HEAD' || statusCode === 204 || statusCode === 304) {
            proxyRes.resume()
            if (!res.writableEnded) res.end()
            finish()
            return
          }

          proxyRes.on('end', () => {
            finish()
          })

          proxyRes.on('close', () => {
            if (!finished && !proxyRes.complete) {
              if (!clientAborted && !isClientClosed(req, res)) {
                logProxyFailureThrottled(req, 'ECONNRESET', 'upstream response closed prematurely')
              }
              if (!res.writableEnded && typeof res.destroy === 'function') {
                res.destroy()
              }
            }
            finish()
          })

          proxyRes.pipe(res)
        })

        proxyReq.on('error', (err) => {
          if (attemptSettled || finished) return
          attemptSettled = true

          if (clientAborted || isClientClosed(req, res)) {
            clientAborted = true
            finish()
            return
          }

          const elapsedMs = Math.max(0, now() - attemptStartedAt)
          if (
            !responseStarted &&
            attempt < maxAttempts &&
            isRetryableSocketError(err, elapsedMs, timeoutMs)
          ) {
            const delayMs = Math.max(0, retryDelayMs * attempt)
            retryTimer = setTimeout(() => {
              retryTimer = null
              attemptRequest(attempt + 1)
            }, delayMs)
            return
          }

          const code = err?.code || err?.message || 'UPSTREAM_ERROR'
          sendProxyUnavailable(req, res, code)
          finish()
        })

        if (canRetry) {
          proxyReq.end()
        } else {
          req.pipe(proxyReq)
        }
      }

      attemptRequest(1)
    })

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
        if (res && !res.writableEnded && typeof res.end === 'function') {
          try {
            res.end()
          } catch {
            // Ignore write errors on already-closed client sockets.
          }
        }
        // Return a string URL after ending `res` so Vite exits proxyMiddleware cleanly without spawning proxy.web()
        return req.url || '/api'
      }
      if (!targetUrl || (!isHttps && !isHttp) || !res || req?.headers?.upgrade) {
        return undefined
      }
      await forwardWithRetry(req, res)
      // Return a string URL after ending `res` so Vite neither spawns proxy.web() nor logs duplicate stack traces.
      return req.url || '/api'
    },
    configure(proxy) {
      proxy.on('proxyReq', (proxyReq, req, res) => {
        if (proxyAgent && !proxyAgent.keepAlive && !proxyReq.headersSent) {
          proxyReq.setHeader('connection', 'close')
        }
        if (enableLongTimeout) {
          if (typeof req?.setTimeout === 'function') req.setTimeout(timeoutMs)
          if (typeof proxyReq?.setTimeout === 'function') proxyReq.setTimeout(timeoutMs)
        }
        if (res && typeof res.on === 'function') {
          res.on('close', () => {
            if (
              !res.writableEnded &&
              typeof proxyReq?.destroy === 'function' &&
              !proxyReq.destroyed
            ) {
              proxyReq.destroy()
            }
          })
        }
      })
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
