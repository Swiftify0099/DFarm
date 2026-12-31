import os from 'node:os'
import path from 'node:path'
import { test, expect } from 'playwright/test'
import {
  assertLiveWriteAllowed,
  resolveArtifactPaths,
  resolveQaTargetConfig,
} from '../helpers/qa-env'
import { QaRunManifest } from '../helpers/qa-manifest'
import { sanitizeText, sanitizeUrlPath } from '../helpers/sanitize'

test.describe('QA Harness Safety Gates & Redaction @security @unit-gate', () => {
  test('SA-GATE-001 fails closed when DFARM_QA_TARGET is absent or invalid', () => {
    expect(() => resolveQaTargetConfig({})).toThrow(/QA_TARGET_REQUIRED/)
    expect(() =>
      resolveQaTargetConfig({ DFARM_QA_TARGET: 'prod', DFARM_QA_BASE_URL: 'https://example.com' })
    ).toThrow(/QA_TARGET_REQUIRED/)
  })

  test('SA-GATE-002 rejects missing DFARM_QA_BASE_URL and target/host mismatches', () => {
    expect(() => resolveQaTargetConfig({ DFARM_QA_TARGET: 'local' })).toThrow(
      /QA_BASE_URL_REQUIRED/
    )
    expect(() =>
      resolveQaTargetConfig({
        DFARM_QA_TARGET: 'local',
        DFARM_QA_BASE_URL: 'https://dfarm-backend.onrender.com',
      })
    ).toThrow(/QA_TARGET_MISMATCH/)
    expect(() =>
      resolveQaTargetConfig({
        DFARM_QA_TARGET: 'staging',
        DFARM_QA_BASE_URL: 'https://dfarm-backend.onrender.com',
      })
    ).toThrow(/QA_STAGING_VIOLATION/)
  })

  test('SA-GATE-003 requires explicit live and live-write flags plus DFARM_QA_RUN_ID', () => {
    expect(() =>
      resolveQaTargetConfig({
        DFARM_QA_TARGET: 'live',
        DFARM_QA_BASE_URL: 'https://super-admin.example.com',
      })
    ).toThrow(/QA_LIVE_GATE_CLOSED/)

    expect(() =>
      resolveQaTargetConfig({
        DFARM_QA_TARGET: 'live',
        DFARM_QA_BASE_URL: 'https://super-admin.example.com',
        DFARM_QA_ALLOW_LIVE: 'true',
        DFARM_QA_ALLOW_LIVE_WRITES: 'true',
      })
    ).toThrow(/QA_RUN_ID_REQUIRED/)

    const readOnlyLive = resolveQaTargetConfig({
      DFARM_QA_TARGET: 'live',
      DFARM_QA_BASE_URL: 'https://super-admin.example.com',
      DFARM_QA_ALLOW_LIVE: 'true',
    })
    expect(() => assertLiveWriteAllowed(readOnlyLive, 'DFARM_QA_2026_DAIRY_01')).toThrow(
      /QA_LIVE_WRITE_GATE_CLOSED/
    )

    const writeLive = resolveQaTargetConfig({
      DFARM_QA_TARGET: 'live',
      DFARM_QA_BASE_URL: 'https://super-admin.example.com',
      DFARM_QA_ALLOW_LIVE: 'true',
      DFARM_QA_ALLOW_LIVE_WRITES: 'true',
      DFARM_QA_RUN_ID: 'DFARM_QA_2026_RUN_TEST01',
    })
    expect(() => assertLiveWriteAllowed(writeLive, 'REAL_DAIRY_01')).toThrow(
      /QA_OWNERSHIP_VIOLATION/
    )
    expect(() => assertLiveWriteAllowed(writeLive, 'DFARM_QA_2026_DAIRY_01')).not.toThrow()
  })

  test('SA-GATE-004 blocks artifact storage inside repo and refuses cleanup of unowned IDs', () => {
    expect(() =>
      resolveArtifactPaths({ DFARM_QA_ARTIFACT_DIR: path.resolve(process.cwd(), 'e2e-artifacts') })
    ).toThrow(/QA_SECURITY_VIOLATION/)

    const tempRoot = path.join(os.tmpdir(), `dfarm-qa-gate-${Date.now()}`)
    const cfg = resolveQaTargetConfig({
      DFARM_QA_TARGET: 'local',
      DFARM_QA_BASE_URL: 'http://127.0.0.1:4173',
      DFARM_QA_RUN_ID: 'DFARM_QA_2026_RUN_GATE01',
      DFARM_QA_ARTIFACT_DIR: tempRoot,
    })
    const manifest = new QaRunManifest(cfg)
    manifest.record({
      recordType: 'DAIRY',
      syntheticIdentifier: 'DFARM_QA_2026_DAIRY_GATE01',
      createdRecordId: 'qa-id-001',
      creationStatus: 'CREATED',
    })
    expect(() => manifest.assertOwnedByCurrentRun('other-real-id')).toThrow(/QA_CLEANUP_REFUSED/)
    expect(manifest.assertOwnedByCurrentRun('qa-id-001').createdRecordId).toBe('qa-id-001')
  })

  test('SA-GATE-005 redacts query strings, UUIDs, JWTs, credentials, OTPs, emails, and phones', () => {
    expect(
      sanitizeUrlPath(
        'https://api.example.com/api/v1/dairies/11111111-2222-3333-4444-555555555555?token=secret&phone=9876543210'
      )
    ).toBe('https://api.example.com/api/v1/dairies/:uuid')

    const redacted = sanitizeText(
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abcdef1234.ghijkl5678 email=admin@example.com phone=9876543210 otp=123456 postgresql://u:p@db.host/pg'
    )
    expect(redacted).not.toContain('eyJhbGci')
    expect(redacted).not.toContain('admin@example.com')
    expect(redacted).not.toContain('9876543210')
    expect(redacted).not.toContain('123456')
    expect(redacted).not.toContain('u:p@db.host')
  })
})
