import crypto from 'node:crypto';

const MAX_IDEMPOTENCY_KEY_LENGTH = 128;

/**
 * Ensures an idempotency key fits within the schema's VARCHAR(128) bound
 * while preserving exact keys <= 128 chars and hashing longer composite keys
 * deterministically so retries stay idempotent without overflowing PostgreSQL.
 */
export function buildBoundedIdempotencyKey(rawKey: string, hashPrefix = 'IDEM'): string {
  if (rawKey.length <= MAX_IDEMPOTENCY_KEY_LENGTH) {
    return rawKey;
  }
  const digest = crypto.createHash('sha256').update(rawKey).digest('hex');
  const safePrefix = hashPrefix.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24) || 'IDEM';
  return `${safePrefix}-${digest}`;
}

export function buildLedgerCollectionIdempotencyKey(
  organizationId: string,
  collectionIdempotencyKey: string
): string {
  return buildBoundedIdempotencyKey(
    `LEDGER-COLL-${organizationId}-${collectionIdempotencyKey}`,
    'LEDGER-COLL'
  );
}
