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
  baseOrigin: string
  baseHost: string
  runId: string
  allowLive: boolean
  allowLiveWrites: boolean
  allowExternalActions: boolean
  mockSandbox: boolean
  artifactPaths: QaArtifactPaths
}

const SYNTHETIC_PREFIX = 'DFARM_QA_2026_'
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

export function generateQaRunId(): string {
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase()
  return `${SYNTHETIC_PREFIX}DAIRY_${stamp}_${suffix}`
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
  const rootDir = configured ? path.resolve(configured) : path.join(os.tmpdir(), 'dfarm-qa-dairy-admin')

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
  for (const dir of Object.values(paths)) {
    fs.mkdirSync(dir, { recursive: true })
  }
}

export function resolvePlaywrightConfigSummary(env: NodeJS.ProcessEnv = process.env): {
  target: QaTarget | 'unconfigured'
  baseUrl: string | null
} {
  const rawTarget = (env.DFARM_QA_TARGET || '').trim().toLowerCase()
  const rawBaseUrl = (env.DFARM_QA_BASE_URL || '').trim()
  if (rawTarget !== 'live' && rawTarget !== 'staging' && rawTarget !== 'local') {
    return { target: 'unconfigured', baseUrl: null }
  }
  if (!rawBaseUrl) return { target: rawTarget, baseUrl: null }
  try {
    const u = new URL(rawBaseUrl)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return { target: rawTarget, baseUrl: null }
    return { target: rawTarget, baseUrl: u.origin }
  } catch {
    return { target: rawTarget, baseUrl: null }
  }
}

export function resolveQaTargetConfig(env: NodeJS.ProcessEnv = process.env): QaTargetConfig {
  const rawTarget = (env.DFARM_QA_TARGET || '').trim().toLowerCase()
  if (rawTarget !== 'live' && rawTarget !== 'staging' && rawTarget !== 'local') {
    throw new Error('QA_CONFIG_ERROR: DFARM_QA_TARGET must be explicitly set to local, staging, or live.')
  }
  const rawBaseUrl = (env.DFARM_QA_BASE_URL || '').trim()
  if (!rawBaseUrl) {
    throw new Error('QA_CONFIG_ERROR: DFARM_QA_BASE_URL must be explicitly set.')
  }
  const parsed = new URL(rawBaseUrl)
  if (parsed.username || parsed.password) {
    throw new Error('QA_SECURITY_VIOLATION: DFARM_QA_BASE_URL must not contain credentials.')
  }
  if (rawTarget === 'local' && !LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error(`QA_CONFIG_ERROR: DFARM_QA_TARGET=local requires loopback host, got ${parsed.hostname}.`)
  }
  const allowLive = env.DFARM_QA_ALLOW_LIVE === 'true'
  const allowLiveWrites = env.DFARM_QA_ALLOW_LIVE_WRITES === 'true'
  const allowExternalActions = env.DFARM_QA_ALLOW_EXTERNAL_ACTIONS === 'true'
  if (rawTarget === 'live' && !allowLive) {
    throw new Error('QA_SAFETY_BLOCK: DFARM_QA_TARGET=live requires DFARM_QA_ALLOW_LIVE=true.')
  }
  if (allowLiveWrites && rawTarget === 'live') {
    throw new Error('QA_SAFETY_BLOCK: Live writes are forbidden in Prompt 2.')
  }
  if (allowExternalActions) {
    throw new Error('QA_SAFETY_BLOCK: External actions (SMS/email/payments) are forbidden in Prompt 2.')
  }

  const artifactPaths = resolveArtifactPaths(env)
  ensureArtifactDirs(artifactPaths)

  return {
    target: rawTarget,
    baseUrl: rawBaseUrl,
    baseOrigin: parsed.origin,
    baseHost: parsed.host,
    runId: (env.DFARM_QA_RUN_ID || '').trim() || generateQaRunId(),
    allowLive,
    allowLiveWrites,
    allowExternalActions,
    mockSandbox: env.DFARM_QA_MOCK_SANDBOX === 'true',
    artifactPaths,
  }
}

export function sanitizeText(input: string): string {
  return String(input || '')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[REDACTED_JWT]')
    .replace(/"?(?:otp|otpCode|password|refreshToken|accessToken|token|proofToken)"?\s*[:=]\s*"?[^",\s}&]+"?/gi, '[REDACTED_SECRET]')
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, '[REDACTED_DB_URI]')
    .replace(/[?&](?:token|ticket|sig|signature)=[^&\s]+/gi, (m) => `${m.split('=')[0]}=[REDACTED]`)
}

export function sanitizeRoutePath(rawUrl: string): string {
  try {
    const u = new URL(rawUrl)
    return sanitizeText(u.pathname + (u.search ? `?${[...u.searchParams.keys()].join('&')}` : ''))
  } catch {
    return sanitizeText(rawUrl)
  }
}

export function extractBodyFieldNames(postData: string | null): string[] {
  if (!postData) return []
  try {
    const parsed = JSON.parse(postData)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return Object.keys(parsed).sort()
    }
  } catch {
    return ['(non-json-body)']
  }
  return []
}
