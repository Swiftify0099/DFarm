import type { Page } from 'playwright/test'
import { isKnownProdHost, type QaTargetConfig } from './qa-env'
import { sanitizeUrlPath } from './sanitize'

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

const SIDE_EFFECT_PATH_PATTERNS = [
  /\/auth\/(?:admin|super-admin|dairy-admin)\/otp\/request/i,
  /\/dairies\/invitations\/otp\/request/i,
  /\/verify-payment/i,
  /\/refund/i,
]

export interface BlockedRequestRecord {
  method: string
  endpoint: string
  reason: string
}

/**
 * Installs defensive request interception:
 * - On `local` runs: aborts outbound requests to known production backend hosts.
 * - On `live` read-only runs: aborts all POST/PUT/PATCH/DELETE calls.
 * - Always blocks OTP/payment external side-effect routes unless DFARM_QA_ALLOW_EXTERNAL_SIDE_EFFECTS=true.
 */
export async function installNetworkSafetyGuard(
  page: Page,
  config: QaTargetConfig
): Promise<BlockedRequestRecord[]> {
  const blocked: BlockedRequestRecord[] = []

  await page.route('**/*', async (route) => {
    const req = route.request()
    const rawUrl = req.url()
    const method = req.method().toUpperCase()

    let parsed: URL
    try {
      parsed = new URL(rawUrl)
    } catch {
      await route.continue()
      return
    }

    if (parsed.protocol === 'data:' || parsed.protocol === 'blob:') {
      await route.continue()
      return
    }

    const host = parsed.hostname.toLowerCase()
    const sanitizedEndpoint = sanitizeUrlPath(rawUrl)

    if (config.target === 'local' && isKnownProdHost(host)) {
      blocked.push({ method, endpoint: sanitizedEndpoint, reason: 'LOCAL_PROD_HOST_BLOCK' })
      await route.abort('blockedbyclient')
      return
    }

    if (config.target === 'staging' && isKnownProdHost(host)) {
      blocked.push({ method, endpoint: sanitizedEndpoint, reason: 'STAGING_PROD_HOST_BLOCK' })
      await route.abort('blockedbyclient')
      return
    }

    if (
      !config.allowExternalSideEffects &&
      MUTATING_METHODS.has(method) &&
      SIDE_EFFECT_PATH_PATTERNS.some((p) => p.test(parsed.pathname))
    ) {
      blocked.push({ method, endpoint: sanitizedEndpoint, reason: 'EXTERNAL_SIDE_EFFECT_BLOCK' })
      await route.abort('blockedbyclient')
      return
    }

    if (config.target === 'live' && !config.allowLiveWrites && MUTATING_METHODS.has(method)) {
      blocked.push({ method, endpoint: sanitizedEndpoint, reason: 'LIVE_READ_ONLY_GUARD' })
      await route.abort('blockedbyclient')
      return
    }

    await route.continue()
  })

  return blocked
}
