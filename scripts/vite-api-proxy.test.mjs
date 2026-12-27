import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import https from 'node:https'
import { EventEmitter } from 'node:events'
import { createResilientApiProxyConfig } from './vite-api-proxy.mjs'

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

test('createResilientApiProxyConfig bypasses ENOTFOUND cleanly without Vite stack spam, cools down for 5s, and recovers on DNS restore', async () => {
  let clock = 1_000_000
  let lookupCalls = 0
  let shouldFailDns = true
  const warnings = []

  const cfg = createResilientApiProxyConfig({
    proxyTarget: 'https://dfarm-backend.onrender.com',
    timeoutMs: 60000,
    lookupHostname: async () => {
      lookupCalls += 1
      if (shouldFailDns) {
        const err = new Error('getaddrinfo ENOTFOUND dfarm-backend.onrender.com')
        err.code = 'ENOTFOUND'
        throw err
      }
      return { address: '127.0.0.1', family: 4 }
    },
    now: () => clock,
    warn: (msg) => warnings.push(msg),
  })

  // 1. Initial ENOTFOUND -> handled in bypass (returns req.url + ends response with 503 JSON)
  const req1 = {
    method: 'GET',
    url: '/api/v1/collections/sessions/active?deviceId=Popat%20Yewale&centerId=4002a164-2c06-4aea-8f74-5d7dd1e9e5ea',
  }
  const res1 = createMockRes()
  const bypass1 = await cfg.bypass(req1, res1, cfg)
  assert.equal(bypass1, req1.url)
  assert.equal(res1.writableEnded, true)
  assert.equal(res1.getStatus(), 503)
  assert.equal(res1.getJson().error.code, 'PROXY_UPSTREAM_UNAVAILABLE')
  assert.equal(res1.getJson().error.upstreamCode, 'ENOTFOUND')
  assert.equal(lookupCalls, 1)
  assert.equal(warnings.length, 1)

  // 2. Subsequent requests within 5s cooldown -> short-circuit without calling lookupHostname or repeating warning spam
  clock += 1500
  const res2 = createMockRes()
  const bypass2 = await cfg.bypass(req1, res2, cfg)
  assert.equal(bypass2, req1.url)
  assert.equal(res2.getStatus(), 503)
  assert.equal(lookupCalls, 1)
  assert.equal(warnings.length, 1)

  // 3. After cooldown expires and DNS recovers -> bypass returns undefined so normal proxy.web executes
  clock += 5000
  shouldFailDns = false
  const res3 = createMockRes()
  const bypass3 = await cfg.bypass(req1, res3, cfg)
  assert.equal(bypass3, undefined)
  assert.equal(res3.writableEnded, false)
  assert.equal(lookupCalls, 2)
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
