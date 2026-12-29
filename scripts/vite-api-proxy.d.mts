import type { ProxyOptions } from 'vite'

export interface ResilientApiProxyConfigOptions {
  proxyTarget: string
  timeoutMs?: number
  enableLongTimeout?: boolean
  maxRetries?: number
  retryDelayMs?: number
  lookupHostname?: (host: string) => Promise<unknown>
  lookupFn?: typeof import('node:dns').lookup
  now?: () => number
  warn?: (msg: string) => void
}

export declare function createIpv4FirstLookup(
  lookupFn?: typeof import('node:dns').lookup
): typeof import('node:dns').lookup

export declare function createResilientApiProxyConfig(
  options: ResilientApiProxyConfigOptions
): ProxyOptions
