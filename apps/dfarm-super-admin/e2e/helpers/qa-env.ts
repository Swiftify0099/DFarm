import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export type QaTarget = 'live' | 'staging' | 'local'

export interface QaArtifactPaths {
  rootDir: string
  htmlReportDir: string
  testResultsDir: string
  screenshotsDir: string
  manifestsDir: string
  telemetryDir: string
}

export interface QaTargetConfig {
  target: QaTarget
  baseUrl: string
  baseHost: string
  baseOrigin: string
  expectedApiHost: string | null
  allowLive: boolean
  allowLiveWrites: boolean
  allowExternalSideEffects: boolean
  runId: string
  cdpUrl: string | null
  interactiveLogin: boolean
  artifactPaths: QaArtifactPaths
}

const KNOWN_PROD_HOST_PATTERNS = [
  /dfarm-backend\.onrender\.com$/i,
  /\.onrender\.com$/i,
  /\.supabase\.co$/i,
  /\.pooler\.supabase\.com$/i,
]

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const QA_RUN_ID_PATTERN = /^DFARM_QA_2026_[A-Z0-9_-]{4,64}$/
const SYNTHETIC_PREFIX = 'DFARM_QA_2026_'

let cachedGeneratedRunId: string | null = null

export function generateQaRunId(): string {
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase()
  return `${SYNTHETIC_PREFIX}RUN_${stamp}_${suffix}`
}

export function resolveSyntheticPrefix(): string {
  return SYNTHETIC_PREFIX
}

export function isPathInsideRepo(candidatePath: string, cwd = process.cwd()): boolean {
  const resolvedCandidate = path.resolve(candidatePath)
  let current = path.resolve(cwd)
  while (true) {
    if (fs.existsSync(path.join(current, '.git'))) {
      const rel = path.relative(current, resolvedCandidate)
      return !rel.startsWith('..') && !path.isAbsolute(rel)
    }
    const parent = path.dirname(current)
    if (parent === current) break
    current = parent
  }
  return false
}

export function resolveArtifactPaths(env: NodeJS.ProcessEnv = process.env): QaArtifactPaths {
  const configured = (env.DFARM_QA_ARTIFACT_DIR || '').trim()
  const rootDir = configured ? path.resolve(configured) : path.join(os.tmpdir(), 'dfarm-qa-super-admin')

  if (configured && isPathInsideRepo(rootDir)) {
    throw new Error(
      `QA_SECURITY_VIOLATION: DFARM_QA_ARTIFACT_DIR (${rootDir}) must point outside the Git repository.`
    )
  }

  return {
    rootDir,
    htmlReportDir: path.join(rootDir, 'html-report'),
    testResultsDir: path.join(rootDir, 'test-results'),
    screenshotsDir: path.join(rootDir, 'screenshots'),
    manifestsDir: path.join(rootDir, 'manifests'),
    telemetryDir: path.join(rootDir, 'telemetry'),
  }
}

export function ensureArtifactDirs(paths: QaArtifactPaths): void {
  for (const dir of [
    paths.rootDir,
    paths.htmlReportDir,
    paths.testResultsDir,
    paths.screenshotsDir,
    paths.manifestsDir,
    paths.telemetryDir,
  ]) {
    fs.mkdirSync(dir, { recursive: true })
  }
}

export function parseAndValidateUrl(raw: string, label: string): URL {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error(`QA_CONFIG_ERROR: ${label} is not a valid absolute URL.`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`QA_CONFIG_ERROR: ${label} must use http: or https: protocol.`)
  }
  if (parsed.username || parsed.password) {
    throw new Error(`QA_SECURITY_VIOLATION: ${label} must not embed credentials.`)
  }
  return parsed
}

export function isKnownProdHost(hostname: string): boolean {
  return KNOWN_PROD_HOST_PATTERNS.some((pattern) => pattern.test(hostname))
}

export function resolvePlaywrightConfigSummary(env: NodeJS.ProcessEnv = process.env): {
  target: QaTarget | 'unconfigured'
  baseUrl: string | null
  baseHost: string | null
} {
  const rawTarget = (env.DFARM_QA_TARGET || '').trim().toLowerCase()
  const rawBaseUrl = (env.DFARM_QA_BASE_URL || '').trim()
  if (rawTarget !== 'live' && rawTarget !== 'staging' && rawTarget !== 'local') {
    return { target: 'unconfigured', baseUrl: null, baseHost: null }
  }
  if (!rawBaseUrl) {
    return { target: rawTarget, baseUrl: null, baseHost: null }
  }
  try {
    const parsed = parseAndValidateUrl(rawBaseUrl, 'DFARM_QA_BASE_URL')
    return { target: rawTarget, baseUrl: parsed.origin, baseHost: parsed.host }
  } catch {
    return { target: rawTarget, baseUrl: null, baseHost: null }
  }
}

/**
 * Fail-closed validation of explicit QA execution target & live write gates.
 * Never falls back silently to production or an unverified localhost origin.
 */
export function resolveQaTargetConfig(env: NodeJS.ProcessEnv = process.env): QaTargetConfig {
  const rawTarget = (env.DFARM_QA_TARGET || '').trim().toLowerCase()
  if (rawTarget !== 'live' && rawTarget !== 'staging' && rawTarget !== 'local') {
    throw new Error(
      'QA_TARGET_REQUIRED: Set DFARM_QA_TARGET to exactly one of "live", "staging", or "local". No silent fallback is permitted.'
    )
  }

  const rawBaseUrl = (env.DFARM_QA_BASE_URL || '').trim()
  if (!rawBaseUrl) {
    throw new Error(
      'QA_BASE_URL_REQUIRED: Set DFARM_QA_BASE_URL explicitly to the target Super Admin origin (e.g. https://... or http://127.0.0.1:4173).'
    )
  }

  const parsedBase = parseAndValidateUrl(rawBaseUrl, 'DFARM_QA_BASE_URL')
  const hostname = parsedBase.hostname.toLowerCase()
  const isLoopback = LOOPBACK_HOSTS.has(hostname)

  const allowLive = env.DFARM_QA_ALLOW_LIVE === 'true'
  const allowLiveWrites = env.DFARM_QA_ALLOW_LIVE_WRITES === 'true'
  const allowExternalSideEffects = env.DFARM_QA_ALLOW_EXTERNAL_SIDE_EFFECTS === 'true'

  if (rawTarget === 'local' && !isLoopback) {
    throw new Error(
      `QA_TARGET_MISMATCH: DFARM_QA_TARGET=local requires a loopback host (localhost/127.0.0.1), received "${parsedBase.host}".`
    )
  }

  if (rawTarget === 'staging') {
    if (isKnownProdHost(hostname)) {
      throw new Error(
        `QA_STAGING_VIOLATION: DFARM_QA_TARGET=staging refuses production host "${parsedBase.host}".`
      )
    }
    if (allowLiveWrites) {
      throw new Error(
        'QA_GATE_MISMATCH: Do not set DFARM_QA_ALLOW_LIVE_WRITES=true when DFARM_QA_TARGET=staging.'
      )
    }
  }

  if (rawTarget === 'live') {
    if (isLoopback) {
      throw new Error(
        `QA_TARGET_MISMATCH: DFARM_QA_TARGET=live cannot target loopback host "${parsedBase.host}".`
      )
    }
    if (!allowLive) {
      throw new Error(
        'QA_LIVE_GATE_CLOSED: DFARM_QA_TARGET=live requires explicit DFARM_QA_ALLOW_LIVE=true.'
      )
    }
  }

  if (allowLiveWrites && rawTarget !== 'live') {
    throw new Error(
      `QA_GATE_MISMATCH: DFARM_QA_ALLOW_LIVE_WRITES=true is valid only with DFARM_QA_TARGET=live (current: "${rawTarget}").`
    )
  }

  const rawApiHost = (env.DFARM_QA_EXPECTED_API_HOST || '').trim()
  let expectedApiHost: string | null = null
  if (rawApiHost) {
    expectedApiHost = rawApiHost.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase()
    if (rawTarget === 'staging' && isKnownProdHost(expectedApiHost)) {
      throw new Error(
        `QA_STAGING_VIOLATION: DFARM_QA_EXPECTED_API_HOST refuses production host "${expectedApiHost}".`
      )
    }
  }

  const rawRunId = (env.DFARM_QA_RUN_ID || '').trim()
  let runId: string
  if (rawRunId) {
    if (!QA_RUN_ID_PATTERN.test(rawRunId)) {
      throw new Error(
        `QA_RUN_ID_INVALID: DFARM_QA_RUN_ID must match ${QA_RUN_ID_PATTERN.source} (e.g. DFARM_QA_2026_RUN_01).`
      )
    }
    runId = rawRunId
  } else {
    if (allowLiveWrites) {
      throw new Error(
        'QA_RUN_ID_REQUIRED: DFARM_QA_ALLOW_LIVE_WRITES=true requires an explicit DFARM_QA_RUN_ID starting with DFARM_QA_2026_.'
      )
    }
    if (!cachedGeneratedRunId) {
      cachedGeneratedRunId = generateQaRunId()
    }
    runId = cachedGeneratedRunId
  }

  const rawCdpUrl = (env.DFARM_QA_CDP_URL || '').trim()
  let cdpUrl: string | null = null
  if (rawCdpUrl) {
    const parsedCdp = parseAndValidateUrl(rawCdpUrl, 'DFARM_QA_CDP_URL')
    if (!LOOPBACK_HOSTS.has(parsedCdp.hostname.toLowerCase())) {
      throw new Error(
        'QA_SECURITY_VIOLATION: DFARM_QA_CDP_URL must point to a loopback debugging endpoint only.'
      )
    }
    cdpUrl = parsedCdp.origin
  }

  const artifactPaths = resolveArtifactPaths(env)

  return {
    target: rawTarget,
    baseUrl: parsedBase.origin,
    baseHost: parsedBase.host,
    baseOrigin: parsedBase.origin,
    expectedApiHost,
    allowLive,
    allowLiveWrites,
    allowExternalSideEffects,
    runId,
    cdpUrl,
    interactiveLogin: env.DFARM_QA_INTERACTIVE_LOGIN === 'true',
    artifactPaths,
  }
}

export function assertLiveWriteAllowed(config: QaTargetConfig, syntheticIdentifier: string): void {
  if (config.target === 'live' && !config.allowLive) {
    throw new Error('QA_LIVE_GATE_CLOSED: Live testing flag DFARM_QA_ALLOW_LIVE=true is required.')
  }
  if (config.target === 'live' && !config.allowLiveWrites) {
    throw new Error(
      'QA_LIVE_WRITE_GATE_CLOSED: Synthetic live writes require DFARM_QA_ALLOW_LIVE_WRITES=true and explicit DFARM_QA_RUN_ID.'
    )
  }
  if (!syntheticIdentifier.startsWith(SYNTHETIC_PREFIX)) {
    throw new Error(
      `QA_OWNERSHIP_VIOLATION: Refusing write for identifier without "${SYNTHETIC_PREFIX}" prefix.`
    )
  }
}

export function formatSanitizedTargetBanner(config: QaTargetConfig): string {
  return [
    `target=${config.target}`,
    `origin=${config.baseOrigin}`,
    `apiHost=${config.expectedApiHost || 'unspecified'}`,
    `runId=${config.runId}`,
    `allowLive=${config.allowLive}`,
    `allowLiveWrites=${config.allowLiveWrites}`,
  ].join(' | ')
}
