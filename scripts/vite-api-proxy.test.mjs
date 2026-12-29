import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import https from 'node:https'
import { EventEmitter } from 'node:events'
import { createIpv4FirstLookup, createResilientApiProxyConfig } from './vite-api-proxy.mjs'

function createMockRes() {
  const headers = {}
  let statusCode = null
  let body = ''
  return {
    headersSent: false,
    writableEnded: false,
    writeHead(code, hdrs) {
      statusCode = code
      Object.assign(headers, hdrs)
      this.headersSent = true
    },
    end(chunk) {
      if (chunk) body += String(chunk)
      this.writableEnded = true
    },
    getStatus: () => statusCode,
    getHeaders: () => headers,
    getJson: () => JSON.parse(body),
  }
}

function listenServer(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve(`http://127.0.0.1:${addr.port}`)
    })
  })
}

function closeServer(server) {
  return new Promise((resolve) => {
    server.closeAllConnections?.()
    server.close(() => resolve())
  })
}

function createViteLikeProxyServer(proxyCfg) {
  return http.createServer(async (req, res) => {
    const result = await proxyCfg.bypass(req, res, proxyCfg)
    if (typeof result === 'string' && res.writableEnded) return
    res.writeHead(418, { 'Content-Type': 'text/plain' })
    res.end('fell-through-to-proxy-web')
  })
}

test('createResilientApiProxyConfig bypasses ENOTFOUND cleanly, cools down for 5s, and recovers on DNS restore', async () => {
  const upstream = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true, url: req.url }))
  })
  const upstreamUrl = await listenServer(upstream)
  const upstreamPort = new URL(upstreamUrl).port
  const originalLookup = (await import('node:dns')).default.lookup

  let clock = 1_000_000
  let lookupCalls = 0
  let shouldFailDns = true
  const warnings = []

  const cfg = createResilientApiProxyConfig({
    proxyTarget: `http://remote-test.invalid:${upstreamPort}`,
    timeoutMs: 5000,
    lookupHostname: async () => {
      lookupCalls += 1
      if (shouldFailDns) {
        const err = new Error('getaddrinfo ENOTFOUND remote-test.invalid')
        err.code = 'ENOTFOUND'
        throw err
      }
      return { address: '127.0.0.1', family: 4 }
    },
    lookupFn: (_host, opts, cb) => originalLookup('127.0.0.1', opts, cb),
    now: () => clock,
    warn: (msg) => warnings.push(msg),
  })

  const proxySrv = createViteLikeProxyServer(cfg)
  const proxyUrl = await listenServer(proxySrv)

  try {
    const path =
      '/api/v1/collections/sessions/active?deviceId=Popat%20Yewale&centerId=4002a164-2c06-4aea-8f74-5d7dd1e9e5ea'

    // 1. Initial ENOTFOUND -> handled in bypass with 503 JSON
    const r1 = await fetch(`${proxyUrl}${path}`)
    assert.equal(r1.status, 503)
    const j1 = await r1.json()
    assert.equal(j1.error.code, 'PROXY_UPSTREAM_UNAVAILABLE')
    assert.equal(j1.error.upstreamCode, 'ENOTFOUND')
    assert.equal(lookupCalls, 1)
    assert.equal(warnings.length, 1)

    // 2. Subsequent requests within 5s cooldown -> short-circuit without calling lookupHostname or warning spam
    clock += 1500
    const r2 = await fetch(`${proxyUrl}${path}`)
    assert.equal(r2.status, 503)
    assert.equal(lookupCalls, 1)
    assert.equal(warnings.length, 1)

    // 3. After cooldown expires and DNS recovers -> forwards cleanly and returns 200 OK
    clock += 5000
    shouldFailDns = false
    const r3 = await fetch(`${proxyUrl}${path}`)
    assert.equal(r3.status, 200)
    assert.deepEqual(await r3.json(), { ok: true, url: path })
    assert.equal(lookupCalls, 2)
  } finally {
    await closeServer(proxySrv)
    await closeServer(upstream)
  }
})

test('createResilientApiProxyConfig handles transient ECONNRESET with 502 and ENOTFOUND error events with 503', () => {
  const warnings = []
  const cfg = createResilientApiProxyConfig({
    proxyTarget: 'https://dfarm-backend.onrender.com',
    warn: (msg) => warnings.push(msg),
  })
  const fakeProxy = new EventEmitter()
  cfg.configure(fakeProxy, cfg)

  const req = { method: 'GET', url: '/api/v1/collections/sessions/active' }
  const resReset = createMockRes()
  fakeProxy.emit('econnreset', Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }), req, resReset)
  assert.equal(resReset.getStatus(), 502)
  assert.equal(resReset.getJson().error.code, 'PROXY_UPSTREAM_UNAVAILABLE')
  assert.equal(resReset.getJson().error.upstreamCode, 'ECONNRESET')

  const resDns = createMockRes()
  fakeProxy.emit('error', Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }), req, resDns)
  assert.equal(resDns.getStatus(), 503)
  assert.equal(resDns.getJson().error.code, 'PROXY_UPSTREAM_UNAVAILABLE')
  assert.equal(resDns.getJson().error.upstreamCode, 'ENOTFOUND')
})

test('createResilientApiProxyConfig disables keep-alive socket pooling to prevent stale TLS ECONNRESET', () => {
  const httpsCfg = createResilientApiProxyConfig({
    proxyTarget: 'https://dfarm-backend.onrender.com',
  })
  assert.ok(httpsCfg.agent instanceof https.Agent)
  assert.notEqual(httpsCfg.agent, https.globalAgent)
  assert.equal(httpsCfg.agent.keepAlive, false)

  const httpCfg = createResilientApiProxyConfig({
    proxyTarget: 'http://localhost:4000',
  })
  assert.ok(httpCfg.agent instanceof http.Agent)
  assert.notEqual(httpCfg.agent, http.globalAgent)
  assert.equal(httpCfg.agent.keepAlive, false)
})

test('createIpv4FirstLookup orders IPv4 ahead of NAT64 IPv6 and preserves IPv6-only fallback', () => {
  const dualStackLookup = createIpv4FirstLookup((_host, _opts, cb) => {
    cb(null, [
      { address: '64:ff9b::d818:3910', family: 6 },
      { address: '64:ff9b::d818:3912', family: 6 },
      { address: '216.24.57.16', family: 4 },
      { address: '216.24.57.18', family: 4 },
    ])
  })

  dualStackLookup('dfarm-backend.onrender.com', { all: true }, (err, addrs) => {
    assert.equal(err, null)
    assert.equal(addrs[0].family, 4)
    assert.equal(addrs[0].address, '216.24.57.16')
    assert.equal(addrs[1].family, 4)
    assert.equal(addrs[2].family, 6)
  })

  dualStackLookup('dfarm-backend.onrender.com', {}, (err, addr, family) => {
    assert.equal(err, null)
    assert.equal(family, 4)
    assert.equal(addr, '216.24.57.16')
  })

  const ipv6OnlyLookup = createIpv4FirstLookup((_host, _opts, cb) => {
    cb(null, [{ address: '2001:db8::1', family: 6 }])
  })
  ipv6OnlyLookup('ipv6-only.example', {}, (err, addr, family) => {
    assert.equal(err, null)
    assert.equal(family, 6)
    assert.equal(addr, '2001:db8::1')
  })
})

test('proxyReq sets Connection: close, destroys aborted upstream requests, and ignores post-abort reset errors', () => {
  const warnings = []
  const cfg = createResilientApiProxyConfig({
    proxyTarget: 'https://dfarm-backend.onrender.com',
    enableLongTimeout: false,
    warn: (msg) => warnings.push(msg),
  })
  const fakeProxy = new EventEmitter()
  cfg.configure(fakeProxy, cfg)

  const headersSet = {}
  let destroyed = false
  const fakeProxyReq = {
    headersSent: false,
    destroyed: false,
    setHeader(k, v) {
      headersSet[k] = v
    },
    destroy() {
      destroyed = true
      this.destroyed = true
    },
  }
  const fakeRes = new EventEmitter()
  fakeRes.writableEnded = false
  fakeRes.headersSent = false
  fakeRes.destroyed = false
  fakeRes.writeHead = () => {
    throw new Error('should not writeHead after abort')
  }
  fakeRes.end = () => {}

  const fakeReq = { method: 'GET', url: '/api/v1/health/live', aborted: false, destroyed: false }
  fakeProxy.emit('proxyReq', fakeProxyReq, fakeReq, fakeRes)
  assert.equal(headersSet.connection, 'close')

  fakeRes.emit('close')
  assert.equal(destroyed, true)

  fakeReq.aborted = true
  fakeProxy.emit('error', Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }), fakeReq, fakeRes)
  assert.equal(warnings.length, 0)
})

test('bypass sends Connection: close upstream, strips it from response, and retries transient GET socket hang ups silently', async () => {
  let getAttempts = 0
  let seenUpstreamConnection = null
  const warnings = []

  const upstream = http.createServer((req, res) => {
    seenUpstreamConnection = req.headers.connection
    getAttempts += 1
    if (req.url === '/api/v1/collections/sessions/active?retry=1' && getAttempts === 1) {
      // Simulate upstream closing TCP socket with FIN before headers (TLSSocket.socketOnEnd -> socket hang up)
      req.socket.end()
      return
    }
    if (req.url === '/api/v1/collections/sessions/active?always-drop=1') {
      req.socket.end()
      return
    }
    res.writeHead(200, {
      'Content-Type': 'application/json',
      Connection: 'close',
      'Set-Cookie': ['a=1', 'b=2'],
    })
    res.end(JSON.stringify({ ok: true, attempts: getAttempts }))
  })
  const upstreamUrl = await listenServer(upstream)

  const cfg = createResilientApiProxyConfig({
    proxyTarget: upstreamUrl,
    retryDelayMs: 5,
    maxRetries: 2,
    warn: (msg) => warnings.push(msg),
  })
  const proxySrv = createViteLikeProxyServer(cfg)
  const proxyUrl = await listenServer(proxySrv)

  try {
    // 1. Transient socket hang up on GET retries automatically and succeeds with zero warnings
    const r1 = await fetch(`${proxyUrl}/api/v1/collections/sessions/active?retry=1`, {
      headers: { Connection: 'keep-alive' },
    })
    assert.equal(r1.status, 200)
    assert.deepEqual(await r1.json(), { ok: true, attempts: 2 })
    assert.equal(seenUpstreamConnection, 'close')
    assert.equal(r1.headers.get('connection'), 'keep-alive')
    assert.deepEqual(r1.headers.getSetCookie(), ['a=1', 'b=2'])
    assert.equal(warnings.length, 0)

    // 2. Persistent socket hang up exhausts retries (3 total attempts) and returns structured 502 JSON
    getAttempts = 0
    const r2 = await fetch(`${proxyUrl}/api/v1/collections/sessions/active?always-drop=1`)
    assert.equal(r2.status, 502)
    assert.equal(getAttempts, 3)
    const j2 = await r2.json()
    assert.equal(j2.error.code, 'PROXY_UPSTREAM_UNAVAILABLE')
    assert.equal(j2.error.upstreamCode, 'ECONNRESET')
    assert.equal(warnings.length, 1)
  } finally {
    await closeServer(proxySrv)
    await closeServer(upstream)
  }
})

test('bypass never retries POST on socket hang up and still returns 502 after body EOF (req.destroyed=true)', async () => {
  let postAttempts = 0
  const warnings = []

  const upstream = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => {
      body += String(c)
    })
    req.on('end', () => {
      postAttempts += 1
      if (req.url === '/api/v1/drop-after-body') {
        req.socket.end()
        return
      }
      res.writeHead(201, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ received: JSON.parse(body) }))
    })
  })
  const upstreamUrl = await listenServer(upstream)

  const cfg = createResilientApiProxyConfig({
    proxyTarget: upstreamUrl,
    retryDelayMs: 5,
    maxRetries: 2,
    warn: (msg) => warnings.push(msg),
  })
  const proxySrv = createViteLikeProxyServer(cfg)
  const proxyUrl = await listenServer(proxySrv)

  try {
    // 1. POST drop after body EOF must NOT hang (Node 22 sets req.destroyed=true on EOF) and must NOT retry
    const r1 = await fetch(`${proxyUrl}/api/v1/drop-after-body`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sample: 42 }),
    })
    assert.equal(r1.status, 502)
    assert.equal(postAttempts, 1)
    assert.equal((await r1.json()).error.upstreamCode, 'ECONNRESET')
    assert.equal(warnings.length, 1)

    // 2. Normal POST forwards body verbatim
    const r2 = await fetch(`${proxyUrl}/api/v1/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ milk: 'COW', fat: 4.2 }),
    })
    assert.equal(r2.status, 201)
    assert.deepEqual(await r2.json(), { received: { milk: 'COW', fat: 4.2 } })
  } finally {
    await closeServer(proxySrv)
    await closeServer(upstream)
  }
})

test('bypass cancels upstream request silently when client aborts mid-flight', async () => {
  const warnings = []
  let upstreamClosed = false
  let markUpstreamStarted
  const upstreamStarted = new Promise((resolve) => {
    markUpstreamStarted = resolve
  })
  let markUpstreamClosed
  const upstreamClosedPromise = new Promise((resolve) => {
    markUpstreamClosed = resolve
  })

  const upstream = http.createServer((req, res) => {
    markUpstreamStarted()
    const timer = setTimeout(() => {
      if (!res.writableEnded) {
        res.writeHead(200)
        res.end('late')
      }
    }, 5000)
    req.on('close', () => {
      clearTimeout(timer)
      upstreamClosed = true
      markUpstreamClosed()
    })
  })
  const upstreamUrl = await listenServer(upstream)

  const cfg = createResilientApiProxyConfig({
    proxyTarget: upstreamUrl,
    retryDelayMs: 5,
    warn: (msg) => warnings.push(msg),
  })
  const proxySrv = createViteLikeProxyServer(cfg)
  const proxyUrl = await listenServer(proxySrv)

  try {
    const ac = new AbortController()
    const pending = fetch(`${proxyUrl}/api/v1/slow`, { signal: ac.signal }).catch(() => null)
    await upstreamStarted
    ac.abort()
    await pending
    await Promise.race([
      upstreamClosedPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('upstream was not closed')), 2000)),
    ])
    assert.equal(upstreamClosed, true)
    assert.equal(warnings.length, 0)
  } finally {
    await closeServer(proxySrv)
    await closeServer(upstream)
  }
})
