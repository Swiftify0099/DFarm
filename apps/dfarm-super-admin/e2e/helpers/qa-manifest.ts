import fs from 'node:fs'
import path from 'node:path'
import { ensureArtifactDirs, type QaTargetConfig } from './qa-env'
import { sanitizeText } from './sanitize'

export interface QaManifestRecord {
  runId: string
  target: QaTargetConfig['target']
  recordType: string
  syntheticIdentifier: string
  createdRecordId: string | null
  creationStatus: 'PENDING' | 'CREATED' | 'FAILED' | 'BLOCKED'
  cleanupEligibility: 'ELIGIBLE' | 'NOT_ELIGIBLE' | 'CLEANED'
  cleanupStatus: 'NOT_NEEDED' | 'PENDING' | 'CLEANED' | 'FAILED' | 'BLOCKED'
  recordedAt: string
  updatedAt: string
}

const SYNTHETIC_PREFIX = 'DFARM_QA_2026_'

/**
 * Tracks synthetic records created strictly by the current QA Run ID.
 * Stored strictly outside tracked Git directories; never contains credentials or PII.
 */
export class QaRunManifest {
  private readonly jsonPath: string
  private readonly mdPath: string
  private readonly records: QaManifestRecord[] = []

  constructor(private readonly config: QaTargetConfig) {
    ensureArtifactDirs(config.artifactPaths)
    this.jsonPath = path.join(config.artifactPaths.manifestsDir, `qa-run-${config.runId}.json`)
    this.mdPath = path.join(config.artifactPaths.manifestsDir, `qa-run-${config.runId}.md`)
    if (fs.existsSync(this.jsonPath)) {
      const existing = JSON.parse(fs.readFileSync(this.jsonPath, 'utf8')) as {
        records?: QaManifestRecord[]
      }
      if (Array.isArray(existing.records)) {
        this.records.push(...existing.records)
      }
    }
  }

  getManifestPaths(): { jsonPath: string; mdPath: string } {
    return { jsonPath: this.jsonPath, mdPath: this.mdPath }
  }

  listRecords(): readonly QaManifestRecord[] {
    return [...this.records]
  }

  record(input: {
    recordType: string
    syntheticIdentifier: string
    createdRecordId: string | null
    creationStatus: QaManifestRecord['creationStatus']
    cleanupEligibility?: QaManifestRecord['cleanupEligibility']
    cleanupStatus?: QaManifestRecord['cleanupStatus']
  }): QaManifestRecord {
    const cleanIdentifier = sanitizeText(input.syntheticIdentifier, 120)
    if (!cleanIdentifier.startsWith(SYNTHETIC_PREFIX)) {
      throw new Error(
        `QA_MANIFEST_VIOLATION: syntheticIdentifier must begin with "${SYNTHETIC_PREFIX}".`
      )
    }

    const now = new Date().toISOString()
    const entry: QaManifestRecord = {
      runId: this.config.runId,
      target: this.config.target,
      recordType: sanitizeText(input.recordType, 60),
      syntheticIdentifier: cleanIdentifier,
      createdRecordId: input.createdRecordId ? sanitizeText(input.createdRecordId, 80) : null,
      creationStatus: input.creationStatus,
      cleanupEligibility:
        input.cleanupEligibility ?? (input.createdRecordId ? 'ELIGIBLE' : 'NOT_ELIGIBLE'),
      cleanupStatus: input.cleanupStatus ?? (input.createdRecordId ? 'PENDING' : 'NOT_NEEDED'),
      recordedAt: now,
      updatedAt: now,
    }
    this.records.push(entry)
    this.flush()
    return entry
  }

  markCleanup(
    createdRecordId: string,
    cleanupStatus: QaManifestRecord['cleanupStatus']
  ): void {
    const target = this.assertOwnedByCurrentRun(createdRecordId)
    target.cleanupStatus = cleanupStatus
    target.cleanupEligibility = cleanupStatus === 'CLEANED' ? 'CLEANED' : target.cleanupEligibility
    target.updatedAt = new Date().toISOString()
    this.flush()
  }

  /**
   * Fails closed unless the exact record ID was registered by THIS QA Run ID
   * with a valid DFARM_QA_2026_ synthetic identifier.
   */
  assertOwnedByCurrentRun(createdRecordId: string): QaManifestRecord {
    const match = this.records.find(
      (r) =>
        r.runId === this.config.runId &&
        r.createdRecordId === createdRecordId &&
        r.syntheticIdentifier.startsWith(SYNTHETIC_PREFIX) &&
        r.cleanupEligibility !== 'NOT_ELIGIBLE'
    )
    if (!match) {
      throw new Error(
        `QA_CLEANUP_REFUSED: Record "${sanitizeText(createdRecordId, 40)}" is not registered as owned by run "${this.config.runId}". Refusing destructive action.`
      )
    }
    return match
  }

  flush(): void {
    fs.writeFileSync(
      this.jsonPath,
      JSON.stringify(
        {
          runId: this.config.runId,
          target: this.config.target,
          baseOrigin: this.config.baseOrigin,
          updatedAt: new Date().toISOString(),
          records: this.records,
        },
        null,
        2
      ),
      'utf8'
    )

    const lines = [
      `# SUPER ADMIN QA RUN MANIFEST — ${this.config.runId}`,
      '',
      `- **Target:** \`${this.config.target}\``,
      `- **Origin:** \`${this.config.baseOrigin}\``,
      `- **Live Writes Gate:** \`${this.config.allowLiveWrites}\``,
      '',
      '| QA Run ID | Synthetic Record Type | Synthetic Identifier | Created Record ID | Creation Status | Cleanup Eligibility | Cleanup Status |',
      '|---|---|---|---|---|---|---|',
    ]

    if (this.records.length === 0) {
      lines.push(
        `| ${this.config.runId} | None | None created | N/A | NOT_RUN | NOT_ELIGIBLE | NOT_NEEDED |`
      )
    } else {
      for (const r of this.records) {
        lines.push(
          `| ${r.runId} | ${r.recordType} | ${r.syntheticIdentifier} | ${r.createdRecordId ?? 'N/A'} | ${r.creationStatus} | ${r.cleanupEligibility} | ${r.cleanupStatus} |`
        )
      }
    }

    fs.writeFileSync(this.mdPath, `${lines.join('\n')}\n`, 'utf8')
  }
}
