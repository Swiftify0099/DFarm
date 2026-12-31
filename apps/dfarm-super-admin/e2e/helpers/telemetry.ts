import fs from 'node:fs'
import path from 'node:path'
import type { Page, Request } from 'playwright/test'
import { ensureArtifactDirs, type QaTargetConfig } from './qa-env'
import { sanitizeText, sanitizeUrlPath } from './sanitize'

export type TelemetryKind =
  | 'console_error'
  | 'page_error'
  | 'request_failed'
  | 'http_error'
  | 'http_timing'

export interface SanitizedTelemetryEvent {
  testCaseId: string
  kind: TelemetryKind
  pageUrl: string
  timestamp: string
  method: string | null
  endpoint: string | null
  status: number | null
  durationMs: number | null
  safeErrorCode: string | null
  message: string
}

/**
 * Captures sanitized console/page/network diagnostics only.
 * Never reads Authorization headers, cookies, OTPs, request bodies, or response bodies.
 */
export class SanitizedTelemetryCollector {
  private readonly events: SanitizedTelemetryEvent[] = []
  private readonly requestStarts = new WeakMap<Request, number>()
  private readonly jsonlPath: string
  private activeTestCaseId = 'UNASSIGNED'

  constructor(private readonly config: QaTargetConfig) {
    ensureArtifactDirs(config.artifactPaths)
    this.jsonlPath = path.join(
      config.artifactPaths.telemetryDir,
      `telemetry-${config.runId}.jsonl`
    )
  }

  setTestCaseId(testCaseId: string): void {
    this.activeTestCaseId = testCaseId
  }

  getEvents(): readonly SanitizedTelemetryEvent[] {
    return [...this.events]
  }

  getErrors(): SanitizedTelemetryEvent[] {
    return this.events.filter((e) => e.kind !== 'http_timing')
  }

  attach(page: Page): () => void {
    const onConsole = (msg: { type: () => string; text: () => string }) => {
      if (msg.type() === 'error') {
        this.push({
          kind: 'console_error',
          pageUrl: sanitizeUrlPath(page.url()),
          method: null,
          endpoint: null,
          status: null,
          durationMs: null,
          safeErrorCode: 'CONSOLE_ERROR',
          message: sanitizeText(msg.text()),
        })
      }
    }

    const onPageError = (err: Error) => {
      this.push({
        kind: 'page_error',
        pageUrl: sanitizeUrlPath(page.url()),
        method: null,
        endpoint: null,
        status: null,
        durationMs: null,
        safeErrorCode: sanitizeText(err.name || 'PAGE_ERROR', 40),
        message: sanitizeText(err.message),
      })
    }

    const onRequest = (req: Request) => {
      this.requestStarts.set(req, Date.now())
    }

    const onRequestFailed = (req: Request) => {
      const start = this.requestStarts.get(req)
      const failureText = req.failure()?.errorText || 'REQUEST_FAILED'
      this.push({
        kind: 'request_failed',
        pageUrl: sanitizeUrlPath(page.url()),
        method: req.method(),
        endpoint: sanitizeUrlPath(req.url()),
        status: null,
        durationMs: start ? Date.now() - start : null,
        safeErrorCode: sanitizeText(failureText.replace(/\s+/g, '_').toUpperCase(), 48),
        message: sanitizeText(failureText),
      })
    }

    const onResponse = (res: {
      request: () => Request
      status: () => number
      url: () => string
      statusText: () => string
    }) => {
      const req = res.request()
      const start = this.requestStarts.get(req)
      const durationMs = start ? Date.now() - start : null
      const status = res.status()
      const endpoint = sanitizeUrlPath(res.url())

      if (status >= 400) {
        this.push({
          kind: 'http_error',
          pageUrl: sanitizeUrlPath(page.url()),
          method: req.method(),
          endpoint,
          status,
          durationMs,
          safeErrorCode: `HTTP_${status}`,
          message: sanitizeText(res.statusText() || `HTTP ${status}`),
        })
      } else if (endpoint.includes('/api/')) {
        this.push({
          kind: 'http_timing',
          pageUrl: sanitizeUrlPath(page.url()),
          method: req.method(),
          endpoint,
          status,
          durationMs,
          safeErrorCode: null,
          message: 'OK',
        })
      }
    }

    page.on('console', onConsole)
    page.on('pageerror', onPageError)
    page.on('request', onRequest)
    page.on('requestfailed', onRequestFailed)
    page.on('response', onResponse)

    return () => {
      page.off('console', onConsole)
      page.off('pageerror', onPageError)
      page.off('request', onRequest)
      page.off('requestfailed', onRequestFailed)
      page.off('response', onResponse)
    }
  }

  private push(
    partial: Omit<SanitizedTelemetryEvent, 'testCaseId' | 'timestamp'>
  ): void {
    const entry: SanitizedTelemetryEvent = {
      testCaseId: this.activeTestCaseId,
      timestamp: new Date().toISOString(),
      ...partial,
    }
    this.events.push(entry)
    fs.appendFileSync(this.jsonlPath, `${JSON.stringify(entry)}\n`, 'utf8')
  }
}
