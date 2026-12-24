import type { ProxyOptions } from 'vite'

export interface ResilientApiProxyConfigOptions {
  proxyTarget: string
  timeoutMs?: number
  enableLongTimeout?: boolean
  lookupHostname?: (host: string) => Promise<unknown>
  now?: () => number
  warn?: (msg: string) => void
}

export declare function createResilientApiProxyConfig(
  options: ResilientApiProxyConfigOptions
): ProxyOptions
